import importlib.util, io, os, unittest
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
spec=importlib.util.spec_from_file_location("ocr",Path(__file__).resolve().parents[1]/"candidates/crm_p3_ocr_LAB_ONLY.py")
ocr=importlib.util.module_from_spec(spec);spec.loader.exec_module(ocr)
def fixture(fmt):
    im=Image.new("RGB",(1200,450),"white")
    draw=ImageDraw.Draw(im)
    font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",48)
    draw.multiline_text((50,55),"Nome fantasia: Loja Exemplo\nCidade: Itapema\nProduto: Trufas\nQuantidade: 30",font=font,fill="black",spacing=20)
    out=io.BytesIO();im.save(out,fmt);return out.getvalue()
class OCR(unittest.TestCase):
    def test_real_png_jpeg_scanned_pdf(self):
        for fmt,mime in (("PNG","image/png"),("JPEG","image/jpeg"),("PDF","application/pdf")):
            result=ocr.recognize_synthetic(fixture(fmt),mime)
            hints={h["label"]:h["value"] for h in result["hints"]}
            self.assertEqual(hints.get("Cidade"),"Itapema")
            self.assertEqual(hints.get("Produto"),"Trufas")
            self.assertEqual(result["pages_read"],1)
            self.assertTrue(all(h["source"]=="ocr" and 0<=h["confidence_min_word"]<=100 for h in result["hints"]))
    def test_invalid_and_limits(self):
        for payload,mime in ((b"fake","application/pdf"),(fixture("PNG"),"image/jpeg"),(b"x"*(ocr.MAX_BYTES+1),"image/png")):
            with self.assertRaises((ValueError,OSError)):ocr.recognize_synthetic(payload,mime)
        old=ocr.MAX_PIXELS;ocr.MAX_PIXELS=100
        try:
            with self.assertRaises(ValueError):ocr.recognize_synthetic(fixture("PNG"),"image/png")
        finally:ocr.MAX_PIXELS=old
    def test_flag_and_remote_credential(self):
        old=os.environ.pop("CRM_P3_LAB_ONLY")
        try:
            with self.assertRaises(ValueError):ocr.recognize_synthetic(b"x","image/png")
        finally:os.environ["CRM_P3_LAB_ONLY"]=old
        os.environ["SUPABASE_DB_URL"]="synthetic-prohibited"
        try:
            with self.assertRaises(ValueError):ocr.recognize_synthetic(b"x","image/png")
        finally:os.environ.pop("SUPABASE_DB_URL")
if __name__=="__main__":unittest.main()
