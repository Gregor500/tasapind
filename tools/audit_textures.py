import io, json, pathlib, re, urllib.request, urllib.parse, zipfile, concurrent.futures
from PIL import Image, ImageOps

ROOT=pathlib.Path('texture-candidates')
ROOT.mkdir(exist_ok=True)
SOURCES=json.loads("{\"rose\":[[\"rosa-tea-marble-slabs-fs81089944-2-2950-x-1920-x-20-mm\",2950,1920],[\"rosa-tea-marble-slabs-fs81089944-1-2950-x-1920-x-20-mm\",2950,1920],[\"rosa-tea-marble-slabs-fs23043627-2050-x-1200-x-20-mm\",2050,1200]],\"white\":[[\"calacatta-marble-slabs-fs42225254-1-2950-x-1960-x-20-mm\",2950,1960]],\"black\":[[\"nero-marquina-marble-slabs-fs92401234-1-3450-x-2000-x-20-mm\",3450,2000]],\"arabescato-corchia\":[[\"arabescato-corchia-marble-slabs-fs42075267-2940-x-1690-x-20-mm\",2940,1690]],\"palissandro\":[[\"palissandro-classico-super-extra-marble-slabs-fs66937210-3000-x-1500-x-30-mm\",3000,1500],[\"palissandro-nuvolato-marble-slabs-fs14741341-3180-x-1770-x-20-mm\",3180,1770]],\"giallo-siena\":[[\"giallo-siena-marble-slabs-fs89650793-4-2800-x-1850-x-20-mm\",2800,1850],[\"giallo-siena-marble-slabs-fs14976358-2620-x-1790-x-30-mm\",2620,1790]],\"sand\":[[\"breccia-sarda-marble-slabs-fs80783013-2920-x-1870-x-20-mm\",2920,1870]],\"rosso-levanto\":[[\"rosso-levanto-marble-slabs-fs17224474-3150-x-1980-x-20-mm\",3150,1980]],\"azul-macaubas\":[[\"azul-macaubas-quartzite-slabs-fs71664344-3330-x-1430-x-20-mm\",3330,1430]],\"grigio-carnico\":[[\"grigio-carnico-marble-slabs-fs48832993-2950-x-1270-x-20-mm\",2950,1270]],\"silver\":[[\"bardiglio-marble-slabs-fs88764666-1-3100-x-1820-x-20-mm\",3100,1820]]}")
UA='Mozilla/5.0 (compatible; Tasapind texture audit; +https://github.com/Gregor500/tasapind)'
def get(url, cap=32_000_000):
    request=urllib.request.Request(url,headers={'User-Agent':UA,'Accept':'*/*'})
    with urllib.request.urlopen(request,timeout=22) as r:
        data=r.read(cap+1)
        if len(data)>cap: raise ValueError('download exceeds limit')
        return data

def normalize(url):
    if url.startswith('//'):url='https:'+url
    u=urllib.parse.urlsplit(url)
    if u.scheme!='https' or u.hostname not in ['findsurfaces.com','www.findsurfaces.com','cdn.shopify.com','mistralstone.com','download.cc0-textures.com']:raise ValueError('Unexpected asset host')
    q=[(k,v) for k,v in urllib.parse.parse_qsl(u.query) if k not in ('width','height','crop','format','quality')]
    path=re.sub(r'_[0-9]+x[0-9]*(?=\.[a-zA-Z]+$)','',u.path)
    return urllib.parse.urlunsplit((u.scheme,u.netloc,path,urllib.parse.urlencode(q),''))
def save(id, img, source, page, physical, license, notes):
    img=ImageOps.exif_transpose(img).convert('RGB')
    w,h=img.size
    if w<1800 or h<900: raise ValueError(f'not sufficiently detailed: {w}x{h}')
    img.thumbnail((3200,3200),Image.Resampling.LANCZOS)
    out=ROOT/(id+'.webp')
    img.save(out,'WEBP',quality=93,method=6)
    return dict(id=id,asset=out.name,sourcePage=page,sourceImage=source,imageWidth=img.width,imageHeight=img.height,originalWidth=w,originalHeight=h,physicalScale=physical,license=license,notes=notes)
def slab(id,entry):
    slug,w,h=entry
    page='https://findsurfaces.com/products/'+slug
    product=json.loads(get(page+'.js',4_000_000))
    imgs=product.get('images',[])
    if not isinstance(imgs,list):raise ValueError('unexpected image collection')
    candidates=[]
    for im in imgs:
        if isinstance(im,dict): im=im.get('src','')
        if not isinstance(im,str):continue
        # The supplier uses -4 for clean, flat face images in existing catalogue.
        if not re.search(r'-4(?:_[0-9]+x[0-9]*)?\.(jpg|jpeg|png|webp)$',urllib.parse.urlsplit(im).path,re.I):continue
        try:
            url=normalize(im)
            img=ImageOps.exif_transpose(Image.open(io.BytesIO(get(url))))
            ratio=img.width/img.height
            if abs(ratio/(w/h)-1)>.25:raise ValueError('aspect ratio does not match slab')
            if img.width<1800 or img.height<900:raise ValueError('small image')
            candidates.append((img.width*img.height,img,url))
        except Exception as e: print(id, 'candidate rejected', str(e))
    if not candidates:raise ValueError('no large clean face photo (-4) identified')
    _,img,url=max(candidates,key=lambda x:x[0])
    return save(id,img,url,page,dict(productWidthMm=w,productHeightMm=h,exactImageScaleVerified=False),'Supplier photograph; reuse permission not confirmed; review before publication','Candidate only; verify visually and confirm usage rights. No upsampling.')
def run(item):
    id,entries=item
    for i,entry in enumerate(entries):
        try:return slab(id,entry)
        except Exception as e: print(id,i,str(e))
    return dict(id=id,error='No qualifying full-face source image found')
def pink_cc0():
    url='https://download.cc0-textures.com/st/pink_pearl_marble-4K.zip'
    try:
        z=zipfile.ZipFile(io.BytesIO(get(url,100_000_000)))
        files=[x for x in z.namelist() if re.search(r'(albedo|diffuse|color|colour|base.?color)',x,re.I) and re.search(r'\.(jpg|jpeg|png|webp)$',x,re.I)]
        if not files:raise ValueError('No base color map')
        img=Image.open(io.BytesIO(z.read(files[0])))
        return save('pink-pearl-cc0',img,url,'https://www.sharetextures.com/textures/floor/pink_pearl_marble',None,'CC0','Photographed pink marble by Ozgen Karagol Arslan. Representative pink marble, not a verified Rosa Tea slab.')
    except Exception as e:return dict(id='pink-pearl-cc0',error=str(e))


# Second pass: use the exact source URLs from the visual search, and ask the
# same supplier for original images instead of its 1200 px catalogue derivatives.
DIRECT=json.loads("{\"rose-real\":[[\"https://www.mykitchenworktop.co.uk/wp-content/uploads/2023/02/d85a8550ac4af63d7f1fdb7b85430728-951b2060-543b-11ed-9661-b9f627a516e4.jpg\",\"https://www.mykitchenworktop.co.uk/product/rosa-tea-marble/\"]],\"ming-original\":[[\"https://mistralstone.com/cdn/shop/files/ming-green-chiaro-marble-slab-mistral-stone.jpg?v=1794387467\",\"https://mistralstone.com/products/ming-green-chiaro-marble-slab\"]],\"ming-classico\":[[\"https://cdn.shopify.com/s/files/1/0272/6956/2456/files/SLMCH2-21529-37-db8e12b2-1750-4977-858e-7ffcaaee13d8-resized_81c0ce83-9000-4484-bd8e-485ac01ca6c6.jpg?v=1769295967\",\"https://www.artistictile.com/products/ming-classico-slmch2\"],[\"https://marbleandtileusa.com/cdn/shop/files/plp_Ming_Classico_SLMCH2.webp?v=1707861160\",\"https://marbleandtileusa.com/products/artistic-tile-ming-classico-marble-slab-3-4-honed-stone\"],[\"https://www.icestone.com/uploads/0-details1.jpg\",\"https://www.icestone.com/the-enduring-appeal-of-ming-classico-marble-product/\"]],\"white-alt\":[[\"https://static.wixstatic.com/media/e1506f_2db8b83c0ce844d08bb9e043bf0cd15a~mv2.jpg\",\"https://www.crownstoneinc.com/product-page/calacatta-marbles\"]],\"grigio-alt\":[[\"https://www.mykitchenworktop.co.uk/wp-content/uploads/2023/02/natural-stones-marble-marmore-grigio-carnico-c-c15558c0-5392-11ed-a004-1180335fd0c0.jpg\",\"https://www.mykitchenworktop.co.uk/product/grigio-carnico-marble/\"]]}")
ORIGINALS=json.loads("{\"rose-original\":\"rosa-tea-1\",\"arabescato-corchia-original\":\"arabescato-corchia-1\",\"giallo-siena-original\":\"giallo-siena-1\",\"sand-original\":\"breccia-sarda-1\",\"rosso-levanto-original\":\"rosso-levanto-1\",\"azul-macaubas-original\":\"azul-macaubas-1\",\"grigio-carnico-original\":\"grigio-carnico-1\"}")
def direct(task):
    id,entries=task
    for url,page in entries:
        try:
            img=Image.open(io.BytesIO(get(url)))
            return save(id,img,url,page,None,'Supplier photograph; reuse permission not confirmed; review before publication','Candidate only; check appearance, crop and colour. Scale is illustrative.')
        except Exception as e: print(id, str(e))
    return dict(id=id,error='No native image passed resolution gate')
for id,name in ORIGINALS.items():
    page='https://www.marmidicarrara.com/en/materials/'+name.rsplit('-',1)[0]
    DIRECT[id]=[('https://www.marmidicarrara.com/api/media/file/'+name+ext,page) for ext in ('.webp','.jpg','.png','.jpeg')]
with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
    records2=list(pool.map(direct,DIRECT.items()))
(ROOT/'audit-pass2.json').write_text(json.dumps(records2,indent=2))
print(json.dumps(records2,indent=2))
