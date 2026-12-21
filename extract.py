"""Read-only PDF extraction. Cache the original page boundaries."""
from pathlib import Path
from pypdf import PdfReader
import json,io,zipfile,sys
BASE=Path(__file__).resolve().parent
ROOT=BASE.parent
CACHE=BASE/'data'
CACHE.mkdir(exist_ok=True)
def read(name,source):
    target=CACHE/(name+'.json')
    if not target.exists() or '--refresh' in sys.argv:
        pdf=PdfReader(source)
        pages=[page.extract_text() for page in pdf.pages]
        target.write_text(json.dumps(pages,ensure_ascii=False),encoding='utf8')
    return json.loads(target.read_text(encoding='utf8'))

if __name__=='__main__':
    read('hsk',next(ROOT.glob('标准/附件1 *pdf')))
    with zipfile.ZipFile(next(ROOT.glob('真题/HSK3*.zip')),metadata_encoding='gbk') as z:
        for name in z.namelist():
            read(Path(name).stem,io.BytesIO(z.read(name)))
