"""The recipe catalogue that ships with the app: Wikibooks recipes and the project's own collection.

The data is prepared by hand with ``python -m app.cli.catalog`` (fetch, build) and kept in
``app/data/catalog.jsonl.gz``; the image turns it into a read-only SQLite file for searching.
"""
