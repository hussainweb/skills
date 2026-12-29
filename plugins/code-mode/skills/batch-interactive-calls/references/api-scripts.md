# API scripts with apikit

`scripts/apikit.py` is a standard-library Python helper for the scripts described in SKILL.md. It is a convenience, not a requirement: a shell script with `curl` and `jq` that follows the same plan is just as good.

What it does:

- **Reads the secret once** per script, from a 1Password reference, another command, or an environment variable, and replaces the value with `[secret]` in anything printed through `out()`.
- **Returns a response for every status.** A 404 or a refused connection is a value to report, not an exception that ends the script.
- **Prints one line per request**: method, path, status and the shape of the body.
- **Collects pages**, by `Link` header or by page number.
- **Sends its own `User-Agent`**, because some WAFs refuse Python's default with a 403.
- **Does not follow redirects**, since following one turns a POST into a GET.

## Exploring

```python
import sys; sys.path.insert(0, "<skill>/scripts")
from apikit import Api, out, shape, save

api = Api("https://pulse.example.com/api", token_ref="op://Automation/Pulse/token")

# Every endpoint you would have guessed at, in one run. probe() sends only
# GET, HEAD and OPTIONS.
api.probe("/openapi.json", "/state", "/resources", "/alerts", ("OPTIONS", "/resources/x"))

# Then as far as the known steps reach: all pages, the join, the answer.
items, last = api.pages("/resources", items=lambda b: b["data"])
out("resources:", str(len(items)), "meta:", shape(last.body.get("meta")))
out("saved:", save("resources.json", items, "<scratch>"))
out("match:", [r for r in items if "grey-havens" in r.get("name", "")])
```

A `probe()` line reads `GET /api/resources -> 200 {data: [5 x {id: str, name: str}], meta: {totalPages: int}}`. A 405 adds its `Allow` header, a redirect its `Location`, and a failure the first 200 characters of the body.

`token_cmd=["pass", "show", "pulse"]` takes any command that prints the credential, and `token_env="API_TOKEN"` one already in the environment. For a header other than `Authorization: Bearer`, pass `header=` and `scheme=`.

## Changing and verifying

```python
before = api.get(f"/resources/{rid}")
body = dict(before.body, maintenance={"start": "22:00", "end": "23:00"})
done = api.call("PUT", f"/resources/{rid}", body=body)
out(done.line())
if not done.ok:
    raise SystemExit("change refused; nothing verified")
after = api.get(f"/resources/{rid}")
out("maintenance:", before.body.get("maintenance"), "->", after.body.get("maintenance"))
```

- Build the body from what the GET returned when the API replaces whole objects, so untouched fields survive.
- For a bulk change, verify each item and end with counts: changed, already correct, failed, with the IDs of the failures.
- A change is sent once. If it may have been applied, read first and then decide; do not resend it.
- When a call returns a new credential, store it with the secret manager in the same script, pass it to `hide()` so it cannot be printed, and report only its ID or name.

## Traps

| Symptom | Cause and fix |
| --- | --- |
| 403 from an API that works in a browser or with `curl` | A WAF refusing the client's default `User-Agent`. `apikit` sends its own; with other clients set one. Do not try to get around a challenge page. |
| 405 Method Not Allowed | Read the `Allow` header; `probe()` prints it. |
| A list has fewer items than expected | Paging. Collect every page before concluding. |
| 301 or 302 on a POST or PUT | Wrong base URL, often `http` for `https` or a missing path prefix. Fix the URL. |
| 401 after it worked earlier | The token expired or was rotated. Run the script again; do not loop. |
| 429 | Wait for `Retry-After` inside the script, with a cap on attempts. |
