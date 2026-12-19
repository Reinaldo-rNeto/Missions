"""Converte .gltf com buffer embutido (base64) em .glb.
Uso: python -I scripts/gltf-para-glb.py <entrada.gltf> <saida.glb>
Usado para os personagens prontos masculinos (Quaternius Ultimate Modular Men, CC0).
"""
import base64, json, struct, sys

src, dst = sys.argv[1], sys.argv[2]
d = json.load(open(src, encoding='utf-8'))
# Decodifica o único buffer (data URI) e remove o uri: no glb o dado vai no chunk BIN
uri = d['buffers'][0].pop('uri')
bin_ = base64.b64decode(uri.split(',', 1)[1])
bin_ += b'\x00' * (-len(bin_) % 4)
d['buffers'][0]['byteLength'] = len(bin_)
js = json.dumps(d, separators=(',', ':')).encode()
js += b' ' * (-len(js) % 4)
total = 12 + 8 + len(js) + 8 + len(bin_)
with open(dst, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, total))
    f.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
    f.write(struct.pack('<II', len(bin_), 0x004E4942) + bin_)
