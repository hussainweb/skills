"""Helpers for a script that makes several API calls in one run.

The Api object reads the credential once and keeps it out of what is printed,
returns a response for every status instead of raising, prints one line per
request, and collects the pages of a list.

Standard library only. Import it from a script in a scratch directory:

    import sys; sys.path.insert(0, "<skill>/scripts")
    from apikit import Api, out, shape, save

See ../references/api-scripts.md for how it is used.
"""

import json
import os
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request

READS = ("GET", "HEAD", "OPTIONS")

_secrets = {}  # source -> value, so a second request for one source costs nothing
_REDACTED = "[secret]"


def secret(ref=None, *, cmd=None, env=None):
    """Return a secret, fetching it at most once per process.

    secret("op://vault/item/field")     1Password CLI
    secret(cmd=["pass", "show", "x"])   any other command that prints it
    secret(env="API_TOKEN")             already in the environment (op run, CI)

    Prefer Api(token_ref=...), which resolves the secret without handing it to
    the script. Use this only when the value has to be placed somewhere Api
    cannot reach, such as a signed body. The value is registered so that out()
    never prints it.
    """
    if env:
        key, value = f"env:{env}", os.environ.get(env)
        if not value:
            raise SystemExit(f"{env} is not set")
        _secrets[key] = value
        return value
    if ref:
        cmd = ["op", "read", "--no-newline", ref]
    key = "\0".join(cmd)
    if key not in _secrets:
        done = subprocess.run(cmd, capture_output=True, text=True)
        if done.returncode != 0:
            # stderr of a secret manager names the item, never the value.
            raise SystemExit(f"could not read secret ({cmd[0]}): {done.stderr.strip()}")
        _secrets[key] = done.stdout.rstrip("\n")
    return _secrets[key]


def hide(value):
    """Register another value to redact, such as a token an API just minted."""
    if value:
        _secrets[f"hidden:{len(_secrets)}"] = str(value)
    return value


def redact(text):
    for value in sorted(_secrets.values(), key=len, reverse=True):
        if value:
            text = text.replace(value, _REDACTED)
    return text


def out(*parts):
    """print(), with every secret this script has read replaced by [secret]."""
    print(redact(" ".join(p if isinstance(p, str) else json.dumps(p, default=str) for p in parts)), flush=True)


def shape(value, depth=3, items=3):
    """Describe a JSON value's structure without its contents.

    {"data": [{"id": 1, "name": "a"}], "meta": {"totalPages": 4}}
    -> {data: [1 x {id: int, name: str}], meta: {totalPages: int}}
    """
    if isinstance(value, dict):
        if depth <= 0:
            return f"{{{len(value)} keys}}"
        inner = ", ".join(f"{k}: {shape(v, depth - 1, items)}" for k, v in list(value.items())[:12])
        more = ", ..." if len(value) > 12 else ""
        return f"{{{inner}{more}}}"
    if isinstance(value, list):
        if not value:
            return "[]"
        kinds = []
        for item in value[:items]:
            described = shape(item, depth - 1, items)
            if described not in kinds:
                kinds.append(described)
        return f"[{len(value)} x {' | '.join(kinds)}]"
    return "null" if value is None else type(value).__name__


def save(name, value, directory=None):
    """Write a response to a private scratch file and return its path.

    Later questions about the same data are answered from this file, with no
    new request and no new secret read.
    """
    directory = directory or os.environ.get("APIKIT_DIR") or os.getcwd()
    path = os.path.join(directory, name)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as handle:
        handle.write(value if isinstance(value, str) else json.dumps(value, indent=1))
    return path


class Response:
    def __init__(self, method, url, status, headers, raw, error=None):
        self.method, self.url, self.status = method, url, status
        self.headers = {k.lower(): v for k, v in headers.items()}
        self.raw, self.error = raw, error
        try:
            self.body = json.loads(raw) if raw.strip() else None
        except ValueError:
            self.body = raw

    @property
    def ok(self):
        return self.status is not None and 200 <= self.status < 300

    def line(self):
        """One line for a report: method, path, status and what came back."""
        path = urllib.parse.urlsplit(self.url).path or "/"
        if self.error:
            return f"{self.method} {path} -> no response: {self.error}"
        text = f"{self.method} {path} -> {self.status}"
        if (self.status == 405 or self.method == "OPTIONS") and "allow" in self.headers:
            text += f" (Allow: {self.headers['allow']})"
        if self.status in (301, 302, 303, 307, 308) and "location" in self.headers:
            text += f" (Location: {self.headers['location']})"
        if self.status == 429 and "retry-after" in self.headers:
            text += f" (Retry-After: {self.headers['retry-after']})"
        if self.ok and self.body is None:
            return text
        if self.ok and not isinstance(self.body, str):
            return f"{text} {shape(self.body)}"
        preview = self.raw if isinstance(self.body, str) else json.dumps(self.body)
        preview = "" if self.body is None else " ".join(preview.split())[:200]
        return f"{text} {preview}".rstrip()

    def next_link(self):
        """The rel="next" URL of a Link header, or None."""
        found = re.search(r'<([^>]+)>\s*;\s*rel="?next"?', self.headers.get("link", ""))
        return found.group(1) if found else None


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # A redirect is reported, not followed: following one silently turns a
    # POST into a GET and can send the Authorization header to another host.
    def redirect_request(self, *args, **kwargs):
        return None


class Api:
    """A base URL and a credential that is read once, on the first request.

        api = Api("https://host/api", token_ref="op://Vault/Item/field")

    token_ref   a 1Password secret reference
    token_cmd   any other command that prints the credential
    token_env   an environment variable that already holds it (op run, CI)
    """

    def __init__(self, base, *, token_ref=None, token_cmd=None, token_env=None, token=None,
                 scheme="Bearer", header="Authorization", headers=None, timeout=30,
                 user_agent="apikit/1 (script)"):
        self.base, self.timeout = base.rstrip("/"), timeout
        # urllib's default User-Agent is refused with a 403 by some WAFs.
        self.headers = {"Accept": "application/json", "User-Agent": user_agent}
        self.headers.update(headers or {})
        self._auth = (token_ref, token_cmd, token_env, hide(token), scheme, header)
        self._opener = urllib.request.build_opener(_NoRedirect)

    def _authorize(self, sent):
        ref, cmd, env, value, scheme, header = self._auth
        if ref or cmd or env:
            value = secret(ref, cmd=cmd, env=env)
        if value:
            sent[header] = f"{scheme} {value}" if scheme else value

    def call(self, method, path, body=None, params=None, headers=None):
        """Make one request. Never raises for an HTTP status or a network error."""
        method = method.upper()
        url = path if path.startswith("http") else f"{self.base}/{path.lstrip('/')}"
        if params:
            url += ("&" if "?" in url else "?") + urllib.parse.urlencode(params, doseq=True)
        sent = dict(self.headers, **(headers or {}))
        self._authorize(sent)
        data = None
        if body is not None:
            data = body if isinstance(body, bytes) else json.dumps(body).encode()
            sent.setdefault("Content-Type", "application/json")
        request = urllib.request.Request(url, data=data, method=method, headers=sent)
        try:
            with self._opener.open(request, timeout=self.timeout) as reply:
                return Response(method, url, reply.status, reply.headers,
                                reply.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as err:
            return Response(method, url, err.code, err.headers,
                            err.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, OSError) as err:
            return Response(method, url, None, {}, "", error=str(getattr(err, "reason", err)))

    def get(self, path, **kw):
        return self.call("GET", path, **kw)

    def probe(self, *requests):
        """Try several requests and print one line each. Returns the responses.

        api.probe("/state", "/resources", ("OPTIONS", "/settings"))
        Sends only requests that read, so it is safe to point at guesses.
        """
        replies = []
        for item in requests:
            method, path = ("GET", item) if isinstance(item, str) else item
            if method.upper() not in READS:
                raise SystemExit(f"probe() refuses {method}: it only sends requests that read")
            replies.append(self.call(method, path))
            out(replies[-1].line())
        return replies

    def pages(self, path, params=None, items=None, page_param="page", start=1, limit=50):
        """Collect every page of a list endpoint.

        Follows a Link rel="next" header when there is one, and otherwise
        raises `page_param` until a page comes back empty. `items` picks the
        list out of each body, e.g. items=lambda b: b["data"]; without it the
        body itself must be the list. Stops after `limit` pages and says so.
        Returns (all_items, last_response).
        """
        collected, previous, page, params = [], None, start, dict(params or {})
        reply = self.call("GET", path, params=params)
        for _ in range(limit):
            if not reply.ok:
                out("stopped:", reply.line())
                break
            chunk = items(reply.body) if items else reply.body
            if not isinstance(chunk, list):
                raise SystemExit(f"pages(): expected a list, got {shape(reply.body)}; pass items=")
            if chunk and chunk == previous:
                out(f"stopped: page {page} repeats the one before, so {page_param}= is ignored")
                break
            collected.extend(chunk)
            previous = chunk
            following = reply.next_link()
            if following:
                reply = self.call("GET", following)
            elif chunk and "link" not in reply.headers:
                page += 1
                reply = self.call("GET", path, params=dict(params, **{page_param: page}))
            else:
                break
        else:
            out(f"stopped after {limit} pages; there may be more")
        return collected, reply
