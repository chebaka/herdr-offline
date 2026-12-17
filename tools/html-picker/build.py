import sys, urllib.parse, pathlib, re
d = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(__file__).parent)
src = (d/"html-picker.js").read_text(encoding="utf-8")
# strip block comment header and line-leading // comments only (safe: no // inside strings at line start)
body = re.sub(r"/\*.*?\*/", "", src, count=1, flags=re.S)
lines = [re.sub(r"([;{])\s+//\s.*$", r"\1", l.strip()) for l in body.splitlines() if l.strip() and not l.strip().startswith("//")]
code = "\n".join(lines)
url = "javascript:" + urllib.parse.quote(code, safe="")
(d/"bookmarklet.txt").write_text(url + "\n", encoding="utf-8")
tpl = (d/"install.template.html").read_text(encoding="utf-8")
(d/"install.html").write_text(tpl.replace("__BOOKMARKLET__", url.replace("&","&amp;").replace('"',"&quot;")), encoding="utf-8")
print(len(url), "chars")
