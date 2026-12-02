from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen
from io import BytesIO
import hashlib, time
from PIL import Image
root=Path(__file__).parent/'media'
root.mkdir(exist_ok=True)
files={
 'boulanger-poster.jpg':'Election législative du 27 Janvier 1889 Général BOULANGER DISSOLUTION - REVISION - CONSTITUANTE VIVE LA REPUBLIQUE, AFF4295.jpg',
 'napoleon-iii.jpg':'Napoleon III in normal attire.jpg',
 'degaulle-kennedy.jpg':'President Kennedy and President De Gaulle at the conclusion of their talks at Elysee Palace, Paris, France.jpg',
}
for out, name in files.items():
    name=name.replace(' ','_')
    h=hashlib.md5(name.encode()).hexdigest()
    url=f'https://upload.wikimedia.org/wikipedia/commons/{h[0]}/{h[:2]}/{quote(name,safe="")}'
    for attempt in range(4):
        try:
            with urlopen(Request(url,headers={'User-Agent':'ShuyuReadingLibrary/1.0 (https://github.com/thr1345833940-bot/personal-reading-library)'}),timeout=45) as res:
                raw=res.read()
            with Image.open(BytesIO(raw)) as im:
                assert im.format=='JPEG' and im.width>=300 and im.height>=300
                im.verify()
            (root/out).write_bytes(raw)
            print(out,len(raw),hashlib.sha256(raw).hexdigest())
            break
        except Exception as exc:
            print(type(exc).__name__,str(exc))
            if attempt==3: raise
            time.sleep(3*(attempt+1))
