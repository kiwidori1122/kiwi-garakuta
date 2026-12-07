"""Real CPU inference plus input/output and cancellation-cleanup checks."""
from pathlib import Path
import hashlib
import json
import tempfile
import unittest
import uuid
from PIL import Image, ImageDraw
from engine import UserError, cleanup_temporary, compose, create_session, mask_for, read_image, save_new


def fixture(path):
    image = Image.new("RGB", (800, 600), "#a6c5d6")
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 410, 800, 600), fill="#d9b995")
    draw.ellipse((190, 430, 650, 510), fill="#a58a71")
    draw.ellipse((480, 202, 662, 426), fill="#b72c37", outline="#84202c", width=8)
    draw.ellipse((519, 240, 622, 386), fill="#a6c5d6")
    draw.rounded_rectangle((212, 178, 535, 465), radius=40, fill="#e7404e", outline="#84202c", width=6)
    draw.ellipse((212, 158, 535, 219), fill="#fff3de", outline="#84202c", width=6)
    draw.ellipse((235, 175, 510, 206), fill="#604332")
    draw.rounded_rectangle((243, 232, 280, 410), radius=15, fill="#f97178")
    image.save(path)


class Checks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.folder = Path(self.temp.name)
        self.source = self.folder / "sample.png"
        fixture(self.source)
        self.job = uuid.uuid4().hex

    def tearDown(self):
        self.temp.cleanup()

    def test_real_model(self):
        image = read_image(self.source)
        mask = mask_for(image, create_session())
        self.assertEqual(mask.size, image.size)
        self.assertLess(mask.getextrema()[0], 20)
        self.assertGreater(mask.getextrema()[1], 230)
        # The mug should be foreground and the far corner background.
        self.assertGreater(mask.getpixel((350, 300)), 180)
        self.assertLess(mask.getpixel((20, 20)), 40)

    def test_outputs_and_no_overwrite(self):
        image = read_image(self.source)
        mask = Image.new("L", image.size, 128)
        before = hashlib.sha256(self.source.read_bytes()).hexdigest()
        out = compose(image, mask, "transparent", "#FFFFFF", False, False)
        first = save_new(out, self.source, self.folder, self.job)
        saved = first.read_bytes()
        second = save_new(out, self.source, self.folder, self.job)
        self.assertNotEqual(first, second)
        self.assertEqual(saved, first.read_bytes())
        self.assertEqual(before, hashlib.sha256(self.source.read_bytes()).hexdigest())
        self.assertFalse(list(self.folder.glob("*.tmp")))
        with Image.open(first) as result:
            self.assertEqual(result.mode, "RGBA")
            self.assertEqual(result.getchannel("A").getextrema(), (128, 128))

    def test_modes_and_crop(self):
        image = Image.new("RGBA", (50, 50), (200, 10, 20, 255))
        mask = Image.new("L", image.size)
        ImageDraw.Draw(mask).rectangle((10, 10, 39, 39), fill=255)
        self.assertEqual(compose(image, mask, "transparent", "#FFFFFF", False, True).size, (30, 30))
        self.assertEqual(compose(image, mask, "color", "#FFFFFF", False, False).getpixel((0, 0)), (255, 255, 255))
        self.assertEqual(compose(image, mask, "mask", "#FFFFFF", True, False).mode, "L")

    def test_existing_transparency(self):
        image = Image.new("RGBA", (2, 2), (255, 0, 0, 0))
        result = compose(image, Image.new("L", image.size, 255), "transparent", "#FFFFFF", False, False)
        self.assertEqual(result.getchannel("A").getextrema(), (0, 0))

    def test_bad_input(self):
        bad = self.folder / "bad.png"
        bad.write_bytes(b"not an image")
        with self.assertRaises(UserError): read_image(bad)
        with self.assertRaises(UserError): compose(read_image(self.source), Image.new("L", (800, 600)), "color", "bad", False, False)

    def test_animation_rejected(self):
        path = self.folder / "animated.webp"
        Image.new("RGB", (10, 10), "red").save(path, save_all=True, append_images=[Image.new("RGB", (10, 10), "blue")])
        with self.assertRaises(UserError): read_image(path)

    def test_metadata_not_copied(self):
        image = Image.new("RGB", (10, 10), "red")
        exif = Image.Exif(); exif[315] = "PRIVATE-FIXTURE"
        image.save(self.source, exif=exif)
        clean = read_image(self.source)
        self.assertNotIn("exif", clean.info)
        out = save_new(clean, self.source, self.folder, self.job)
        self.assertNotIn(b"PRIVATE-FIXTURE", out.read_bytes())

    def test_cleanup_scoped(self):
        own = self.folder / (".kiwi-background-" + self.job + "-sample.tmp")
        other = self.folder / (".kiwi-background-" + uuid.uuid4().hex + "-other.tmp")
        own.write_bytes(b"owned"); other.write_bytes(b"not owned")
        cleanup_temporary(self.folder, self.job)
        self.assertFalse(own.exists()); self.assertTrue(other.exists())


if __name__ == "__main__":
    unittest.main()
