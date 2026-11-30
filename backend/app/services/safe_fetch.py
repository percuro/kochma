"""Fetch a page someone names, without becoming a way into the network the server stands in.

The address a person hands in could point at the server itself, at a router, at a cloud
provider's metadata service or at another container. So:

- only http and https on their usual ports, no user name in the address;
- the host name is resolved here, every address it has must be a public one, and the request
  then goes to exactly that address (the name cannot change its answer in between);
- redirects are followed by hand, each one checked the same way;
- the answer is read up to a limit and within a time.

IMPORT_ALLOWED_HOSTS names hosts that are exempt (a recipe site at home).
"""

import ipaddress
import socket
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

import httpx
from fastapi import status

from app.config import get_import_allowed_hosts
from app.errors import AppError

MAX_REDIRECTS = 5
TIMEOUT = httpx.Timeout(10.0, connect=5.0)
PORTS = {"http": 80, "https": 443}
# Says what it is, without naming the instance or who runs it
USER_AGENT = "Mozilla/5.0 (compatible; recipe-importer)"

Resolver = Callable[[str, int], list[str]]


@dataclass(frozen=True)
class Fetched:
    url: str
    content_type: str
    body: bytes
    charset: str | None
    status: int = 200


def _refused(reason: str) -> AppError:
    return AppError(status.HTTP_422_UNPROCESSABLE_CONTENT, "fetch_refused", f"This address cannot be fetched: {reason}")


def _failed(reason: str) -> AppError:
    return AppError(status.HTTP_502_BAD_GATEWAY, "fetch_failed", f"The page could not be loaded: {reason}")


def resolve(host: str, port: int) -> list[str]:
    try:
        found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError):
        return []
    return list(dict.fromkeys(info[4][0] for info in found))


def is_public(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not ip.is_multicast


def _target(url: str, resolver: Resolver) -> tuple[str, str, str]:
    """(address to connect to, host header, host name) for a URL that may be fetched."""
    parts = urlsplit(url)
    scheme = parts.scheme.lower()
    if scheme not in PORTS:
        raise _refused("only http and https")
    if parts.username is not None or parts.password is not None:
        raise _refused("no user name in the address")
    host = (parts.hostname or "").lower().rstrip(".")
    if not host:
        raise _refused("no host")
    try:
        port = parts.port or PORTS[scheme]
    except ValueError:
        raise _refused("invalid port") from None
    exempt = host in get_import_allowed_hosts()
    if port != PORTS[scheme] and not exempt:
        raise _refused("unusual port")
    addresses = resolver(host, port)
    if not addresses:
        raise _failed("unknown host")
    if not exempt and not all(is_public(address) for address in addresses):
        raise _refused("not a public address")
    address = addresses[0]
    literal = f"[{address}]" if ":" in address else address
    path = parts.path or "/"
    query = f"?{parts.query}" if parts.query else ""
    default = port == PORTS[scheme]
    return (
        f"{scheme}://{literal}{'' if default else f':{port}'}{path}{query}",
        host if default else f"{host}:{port}",
        host,
    )


def fetch(
    url: str,
    *,
    max_bytes: int,
    accept: str,
    resolver: Resolver = resolve,
    transport: httpx.BaseTransport | None = None,
    user_agent: str = USER_AGENT,
    statuses: tuple[int, ...] = (200,),
) -> Fetched:
    """The body of ``url`` with one of ``statuses`` (an API may answer "not known" with 404);
    raises AppError fetch_refused, fetch_failed or fetch_too_large."""
    with httpx.Client(transport=transport, timeout=TIMEOUT, follow_redirects=False, trust_env=False) as client:
        for _ in range(MAX_REDIRECTS + 1):
            target, host_header, host = _target(url, resolver)
            headers = {"Host": host_header, "User-Agent": user_agent, "Accept": accept, "Accept-Encoding": "gzip"}
            # The certificate must be the one of the host name, although the request goes to its address
            extensions = {"sni_hostname": host} if target.startswith("https://") else {}
            try:
                with client.stream("GET", target, headers=headers, extensions=extensions) as response:
                    if response.status_code in (301, 302, 303, 307, 308):
                        location = response.headers.get("location")
                        if not location:
                            raise _failed("redirect without a target")
                        url = urljoin(url, location)
                        continue
                    if response.status_code not in statuses:
                        raise _failed(f"status {response.status_code}")
                    body = bytearray()
                    for chunk in response.iter_bytes():
                        body.extend(chunk)
                        if len(body) > max_bytes:
                            raise AppError(
                                status.HTTP_422_UNPROCESSABLE_CONTENT,
                                "fetch_too_large",
                                "The page is too large",
                                max_kb=max_bytes // 1024,
                            )
                    content_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
                    return Fetched(url, content_type, bytes(body), response.charset_encoding, response.status_code)
            except httpx.HTTPError as exc:
                raise _failed(type(exc).__name__) from None
        raise _failed("too many redirects")
