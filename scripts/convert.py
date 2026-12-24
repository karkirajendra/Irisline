"""Convert only the pinned Intel FP32 gaze IR and compare its numerical outputs."""
import hashlib
import sys
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as ort
import openvino as ov
from onnx import helper as h, numpy_helper as nh, TensorProto as T

base = 'https://storage.openvinotoolkit.org/repositories/open_model_zoo/2023.0/models_bin/1/gaze-estimation-adas-0002/FP32/gaze-estimation-adas-0002.'
folder = Path(sys.argv[1] if len(sys.argv)>1 else '.intel')
folder.mkdir(exist_ok=True)
for ext, digest in [
    ('xml','2c70fa1448aa923869b96848f1d218ac2efab5f718a57b486d7256c46853726fde71e3165398458e973200612e17529c'),
    ('bin','044e39075331a7e5b3a7da7a39ccc40defda03326375295aa091b273e7395b3ab92db076d7828b9a68795fd496b572c8')]:
    f=folder/f'gaze.{ext}'
    if not f.exists():
        urllib.request.urlretrieve(base+ext,f)
    if hashlib.sha384(f.read_bytes()).hexdigest()!=digest:
        raise ValueError(f'Unexpected model contents {f}')
xml=folder/'gaze.xml'
ir=ET.parse(xml)
weights=(folder/'gaze.bin').read_bytes()
inputs, params, nodes, names = [], [], [], {}
def ints(s):
    return [int(i) for i in s.split(',') if i.strip()]
for layer in ir.findall('layers/layer'):
    idx=layer.get('id')
    # Layer 129 has shape [1,3,1,1]. Both remaining slices select singleton axes.
    if int(idx)>129:
        break
    kind=layer.get('type')
    d=layer.find('data')
    name=names[idx]=layer.get('name') if kind=='Parameter' else 'v'+idx
    if kind=='Parameter':
        inputs.append(h.make_tensor_value_info(name,T.FLOAT,ints(d.get('shape'))))
    elif kind=='Const':
        dtype={'i64':'<i8','f32':'<f4'}[d.get('element_type')]
        start=int(d.get('offset'))
        a=np.frombuffer(weights[start:start+int(d.get('size'))],dtype=dtype)
        params.append(nh.from_array(a.reshape(ints(d.get('shape'))),name))
    else:
        edges=ir.findall(f"edges/edge[@to-layer='{idx}']")
        args=[names[e.get('from-layer')] for e in sorted(edges,key=lambda e:int(e.get('to-port')))]
        attrs={}
        if kind=='Convolution':
            attrs=dict(strides=ints(d.get('strides')),dilations=ints(d.get('dilations')),
                       pads=ints(d.get('pads_begin'))+ints(d.get('pads_end')))
        if kind=='Concat':
            attrs['axis']=int(d.get('axis'))
        op={'Convolution':'Conv','Multiply':'Mul','ReLU':'Relu'}.get(kind,kind)
        nodes.append(h.make_node(op,args,[name],**attrs))
nodes.append(h.make_node('Flatten',['v129'],['gaze_vector'],axis=1))
graph=h.make_graph(nodes,'Intel gaze-estimation-adas-0002',inputs,
                   [h.make_tensor_value_info('gaze_vector',T.FLOAT,[1,3])],params)
model=h.make_model(graph,opset_imports=[h.make_opsetid('',13)],ir_version=8)
onnx.checker.check_model(model)
ref=ov.Core().compile_model(str(xml),'CPU',{'INFERENCE_PRECISION_HINT':'f32'})
session=ort.InferenceSession(model.SerializeToString(),providers=['CPUExecutionProvider'])
rng=np.random.default_rng(14)
errors=[]
for i in range(16):
    sample={k.name:rng.uniform(0,255,k.shape).astype('float32') for k in session.get_inputs()}
    sample['head_pose_angles']=rng.uniform(-30,30,(1,3)).astype('float32')
    actual=session.run(None,sample)[0]
    target=ref(sample)[0]
    np.testing.assert_allclose(actual,target,atol=1e-4,rtol=1e-4)
    errors.append(abs(actual-target).max())
print('Maximum absolute difference:',max(errors))
onnx.save(model,'public/gaze.onnx')
