import pathlib
from PIL import Image
root=pathlib.Path('texture-candidates')
im=Image.open(root/'ming-classico.webp')
assert im.size==(3200,2085), im.size
crop=im.crop((55,40,3130,2035))
crop.save(root/'ming-classico-clean.webp','WEBP',quality=93,method=6)
print(crop.size)
