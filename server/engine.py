"""CPU counterpart of public/engine.mjs. No images are persisted."""
from pathlib import Path
from time import perf_counter
from math import atan2, degrees, hypot

import cv2
import mediapipe as mp
import numpy as np
import onnxruntime as ort
from mediapipe.tasks.python import BaseOptions, vision

ROOT = Path(__file__).resolve().parents[1] / 'public'


def opts(asset):
    return BaseOptions(model_asset_path=str(ROOT / asset))


def crop(image, a, b):
    height, width = image.shape[:2]
    side = max(1, round(1.8 * hypot((a.x-b.x)*width, (a.y-b.y)*height)))
    center = ((a.x+b.x)*width/2, (a.y+b.y)*height/2)
    patch = cv2.getRectSubPix(image, (side, side), center)
    return cv2.resize(patch, (60, 60))


class Engine:
    def __init__(self, lite, scene, multi=False):
        self.models = []
        self.face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
            base_options=opts('face.task'), num_faces=3 if scene or multi else 1,
            min_face_presence_confidence=.6, output_face_blendshapes=True,
            output_facial_transformation_matrixes=True))
        self.models.append(self.face)
        self.net = None
        self.scene = scene
        if not lite:
            options = ort.SessionOptions()
            options.intra_op_num_threads = 2
            self.net = ort.InferenceSession(str(ROOT/'gaze.onnx'), options, providers=['CPUExecutionProvider'])
        if scene:
            self.objects = vision.ObjectDetector.create_from_options(vision.ObjectDetectorOptions(
                base_options=opts('objects.tflite'), score_threshold=.42, max_results=12))
            self.pose = vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(
                base_options=opts('pose.task'), num_poses=3))
            self.models.extend([self.objects, self.pose])

    def close(self):
        for model in self.models:
            model.close()

    def run(self, payload):
        start = perf_counter()
        frame = cv2.imdecode(np.frombuffer(payload, np.uint8, offset=1), cv2.IMREAD_COLOR)
        if frame is None or max(frame.shape) > 1280:
            raise ValueError('Invalid frame')
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        r = self.face.detect(image)
        faces = []
        for p, mat, shapes in zip(r.face_landmarks, r.facial_transformation_matrixes, r.face_blendshapes):
            m = mat.flatten(order='F').tolist()
            left, right = crop(frame, p[33], p[133]), crop(frame, p[362], p[263])
            gray = [cv2.cvtColor(x, cv2.COLOR_BGR2GRAY) for x in (left, right)]
            face = dict(p=[dict(x=q.x, y=q.y) for q in p], m=m,
                        shapes={c.category_name: c.score for c in shapes if c.category_name.startswith('eye')},
                        eyeStats=[dict(light=float(x.mean()), contrast=float(x.std())) for x in gray])
            for key in ('light', 'contrast'):
                face[key] = min(x[key] for x in face['eyeStats'])
            if self.net:
                angles = [atan2(m[8], m[10]), atan2(-m[9], hypot(m[8], m[10])), atan2(-m[1], m[5])]
                face['vector'] = self.net.run(None, {
                    'left_eye_image': cv2.dnn.blobFromImage(left),
                    'right_eye_image': cv2.dnn.blobFromImage(right),
                    'head_pose_angles': np.float32([[degrees(a) for a in angles]])
                })[0][0].tolist()
            faces.append(face)
        result = dict(faces=faces)
        if payload[0] and self.scene:
            objects = []
            h, w = frame.shape[:2]
            for d in self.objects.detect(image).detections:
                b, c = d.bounding_box, d.categories[0]
                objects.append(dict(x=b.origin_x/w, y=b.origin_y/h, w=b.width/w, h=b.height/h,
                                    name=c.category_name, score=c.score))
            result['regions'] = objects
            result['poses'] = [[dict(x=q.x, y=q.y, visibility=q.visibility) for q in pose]
                               for pose in self.pose.detect(image).pose_landmarks]
        result['ms'] = (perf_counter() - start) * 1000
        return result
