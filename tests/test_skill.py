"""Small contract tests. No inference, third-party subtitle files or services."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("cueglass_skill", ROOT / "skills/cueglass/scripts/audit.py")
app = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(app)


def cue(begin, end, number=1, text="Test"):
    return dict(start=begin, end=end, pos=number, number=str(number), raw=text, text=text)


def item(text):
    return f"3\r\n00:00:02,000 --> 00:00:03.500\r\n{text}\r\n".encode("utf-8-sig")


def values(text):
    return app.inventory(app.quantities(text))


class Alignment(unittest.TestCase):
    def test_bom_markup_and_index(self):
        c, = app.parse_srt(item("<i>A</i>\r\n&amp; B"), "EN")
        self.assertEqual((c["number"], c["start"], c["end"], c["text"]), ("3", 2000, 3500, "A & B"))
        self.assertIn("<i>", c["raw"])

    def test_invalid(self):
        for content in [b"", b"\xff", b"1\nbroken\ntitle", item("x").replace(b"03.500", b"01.000"),
                        item("").replace(b"02,000", b"72,000"), item("x") + item("y")]:
            with self.subTest(content=content[:20]), self.assertRaises(ValueError):
                app.parse_srt(content, "source")

    def test_touching_is_not_overlapping(self):
        self.assertEqual(len(app.components([cue(0,7)], [cue(7,10)])), 2)

    def test_sliver_is_ignored(self):
        rows = app.components([cue(0,1000),cue(1000,2000)], [cue(990,2000)])
        self.assertEqual([len(r["b"]) for r in rows], [0,1])

    def test_uncertain_half(self):
        rows = app.components([cue(0,1000)], [cue(701,1701)])
        self.assertTrue(rows[0]["weak"])

    def test_split_and_join(self):
        for left, right in [([cue(0,3000)], [cue(0,1800),cue(1800,3000)]),
                            ([cue(0,1100),cue(1100,3000)], [cue(0,3000)])]:
            row, = app.components(left, right)
            self.assertEqual((row["a"],row["b"]), (left,right))

    def test_noncontiguous_numbers(self):
        rows = app.components([cue(700,900,3),cue(0,500,3)],[cue(5,510,70),cue(701,901,2)])
        self.assertEqual([r["a"][0]["start"] for r in rows], [0,700])

    def test_seen_once(self):
        import random
        rnd = random.Random(20)
        for _ in range(120):
            tracks = [[cue(n,n+rnd.randint(5,210),i+1) for i,n in enumerate(
                rnd.sample(range(0,9000),rnd.randint(2,55)))] for _ in range(2)]
            rows = app.components(*tracks)
            for src, key in zip(tracks, "ab"):
                self.assertEqual(sorted(x["pos"] for r in rows for x in r[key]),list(range(1,len(src)+1)))

    def test_index_replay(self):
        idx = app.build_index(ROOT/'examples/cut.en.srt',ROOT/'examples/cut.zh.srt')
        self.assertEqual(idx["counts"],dict(intervals=20,paired=18,sourceCues=20,targetCues=20))
        self.assertEqual(idx["rows"][13]["en"], "Make sure the title is visible for 3 seconds.")
        self.assertEqual(idx["rows"][14]["zh"], "导出前暂停 2 秒。")
        self.assertEqual(idx["rows"][2]["startTime"], "00:00:09.000")


class Quantities(unittest.TestCase):
    def test_equivalent_values(self):
        for en,zh in [
            ("1.5 seconds", "1500毫秒"), ("60 seconds","1 分钟"), ("1 minute", "60000 ms"),
            ("1000 B","1 kB"), ("1 MiB","1,048,576 字节"), ("1.5 kHz","1500 Hz"),
            ("−6 dB","-6 分贝"), ("24 fps","２４ 帧／秒"), ("32 pixels","32 像素"),
            ("1,200.50 ms","1.2005 秒"), ("8 percent","8％"), ("720p", "720p"),
            ("2 hours","120 分钟"),(".5 s","500ms"),("3-5 frames","3–5 帧"),
            ("1.5 Gb","1500 Mb"), ("2 MB + 3 MB","3 MB + 2 MB")]:
            with self.subTest(en=en):
                self.assertTrue(values(en))
                self.assertEqual(values(en),values(zh))

    def test_differences(self):
        for en, zh in [("1 MB","1 MiB"),("500 ms","500 秒"),("2.5%","2.5个百分点"),
                       ("24 frames","24fps"),("−8 dB","+8 dB"),("5 MB","5 Mb"),
                       ("2 mins","2"),("4, 4","4"),("720p","1080p"),("2 Hz","2 kHz"),
                       ("Cut it after 5 seconds.","接着裁剪。")]:
            with self.subTest(en=en):
                self.assertNotEqual(values(en), values(zh))

    def test_masks_values(self):
        self.assertEqual(app.mask_values("−6 dB in 2.5 seconds"),"X in X")
        self.assertEqual(app.mask_values("不要调到 60% 以下"),"不要调到 X 以下")

    def test_state_tension(self):
        self.assertEqual(app.state_tension("Retain the lock.","解除锁定。"),["Retain","解除"])
        self.assertEqual(app.state_tension("Remove the guide.","保留参考线。"),["Remove","保留"])
        self.assertIsNone(app.state_tension("Keep the lock.","不要解除锁定。"))
        self.assertIsNone(app.state_tension("Leave the lock on.","保持锁定。"))

    def test_lexical_controls(self):
        self.assertFalse(app.negation_marker("Don't press the button.","别按。"))
        self.assertTrue(app.negation_marker("Don’t press it.","请按一下。"))
        self.assertFalse(app.negation_marker("Play the clip.","播放视频。"))


class Safety(unittest.TestCase):
    def test_formula_values_are_text(self):
        for s in ["=SUM(2,3)","\t+1","\ufeff -4","@x","＝1", " +cmd"]:
            self.assertTrue(app.cell(s).startswith("'"))
        self.assertEqual(app.cell("06:45"), "06:45")

    def test_markup_stays_data(self):
        text = '</script><script>unsafe()</script>& $' + chr(96)
        page = app.as_page({"text":text}, ROOT/'ui/view.html').decode()
        self.assertNotIn(text,page)
        self.assertNotIn("<script>unsafe()",page)
        decoded = page.split('<script id="payload" type="application/json">')[1].split("</script>")[0]
        self.assertEqual(json.loads(decoded)["text"],text)

    def test_without_network(self):
        template = (ROOT/'ui/view.html').read_text(encoding="utf8")
        self.assertIn("connect-src 'none'",template)
        self.assertNotRegex(template,r'(?:src|href)\s*=\s*["\x27]https?:')
        self.assertNotIn("innerHTML", template)
        self.assertNotIn("fetch(", template)

    def test_existing_file_is_safe(self):
        with tempfile.TemporaryDirectory() as d:
            name=Path(d)/"kept"
            app.write_new(name,b"old")
            with self.assertRaises(FileExistsError):
                app.write_new(name,b"new")
            self.assertEqual(name.read_bytes(), b"old")

    def test_invalid_claim(self):
        idx = app.build_index(ROOT/'examples/cut.en.srt',ROOT/'examples/cut.zh.srt')
        stub = dict(version=1, source=idx["sha256"], rows=[dict(id=x["id"], pairHash="wrong") for x in idx["rows"]])
        with self.assertRaisesRegex(ValueError,"different text"):
            app.assemble(idx,stub)
        stub["rows"].pop()
        with self.assertRaisesRegex(ValueError,"Missing Spark"):
            app.assemble(idx,stub)


if __name__ == "__main__":
    unittest.main()
