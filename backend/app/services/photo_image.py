"""Turn what was sent into the two JPEGs the app stores.

Every photo is decoded and written again: the stored file is a plain JPEG of a known size
whatever was sent, it carries no position or camera data, and it is upright (the rotation a
phone only notes in the file is applied).
"""

import io

from PIL import Image, ImageOps, UnidentifiedImageError

FORMATS = {"JPEG", "PNG", "WEBP", "AVIF", "MPO"}
MAX_SIDE = 1600
SMALL_SIDE = 480
# A photo of 40 megapixels still decodes in well under a second; anything larger is refused
MAX_PIXELS = 40_000_000


class InvalidImage(ValueError):
    pass


def _jpeg(image: Image.Image, side: int, quality: int) -> bytes:
    copy = image.copy()
    copy.thumbnail((side, side), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    copy.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
    return out.getvalue()


def normalise(data: bytes) -> tuple[bytes, bytes, int, int]:
    """(photo, small copy, width, height of the photo); raises InvalidImage for anything that is not a photo."""
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.format not in FORMATS:
                raise InvalidImage("unsupported format")
            if image.width * image.height > MAX_PIXELS:
                raise InvalidImage("too many pixels")
            image.draft("RGB", (MAX_SIDE, MAX_SIDE))  # JPEG: decode at a smaller scale right away
            upright = ImageOps.exif_transpose(image)
            if upright.mode in ("RGBA", "LA", "P"):
                # Transparent parts become white, like the page behind them
                rgba = upright.convert("RGBA")
                flat = Image.new("RGB", rgba.size, (255, 255, 255))
                flat.paste(rgba, mask=rgba.getchannel("A"))
                upright = flat
            else:
                upright = upright.convert("RGB")
            photo = _jpeg(upright, MAX_SIDE, 82)
            small = _jpeg(upright, SMALL_SIDE, 76)
            ratio = min(1, MAX_SIDE / max(upright.size))
            width, height = (max(1, round(side * ratio)) for side in upright.size)
    except InvalidImage:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as exc:
        raise InvalidImage(str(exc)) from None
    return photo, small, width, height
