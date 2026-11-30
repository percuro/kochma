"""Offline drafts are sent with an Idempotency-Key: sending one twice saves it once.

No route creates entries yet, so this tests the service the shopping list will use.
"""

import unittest

from fastapi import status

from app.errors import AppError
from app.models.idempotency import IdempotencyKey
from app.models.user import User
from app.services import idempotency
from app.services.access import load_group_context
from tests.support import GroupSetupMixin

KEY = "draft-0001-abcdef"


class IdempotencyTest(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.db = self.env.SessionLocal()
        self.ctx = load_group_context(self.db, self.db.get(User, self.alex_id), self.gid)

    def tearDown(self):
        # Before the environment disposes of the in-memory database
        self.db.close()
        super().tearDown()

    def test_key_format(self):
        self.assertIsNone(idempotency.idempotency_key(None))
        self.assertEqual(idempotency.idempotency_key(KEY), KEY)
        for bad in ("short", "has space 123", "x" * 65):
            with self.subTest(key=bad), self.assertRaises(AppError) as raised:
                idempotency.idempotency_key(bad)
            self.assertEqual(raised.exception.code, "invalid_idempotency_key")

    def test_second_request_finds_the_first(self):
        self.assertIsNone(idempotency.previous(self.ctx, KEY, "item"))
        self.assertEqual(idempotency.commit(self.ctx, KEY, "item", 41), 41)
        self.assertEqual(idempotency.previous(self.ctx, KEY, "item"), 41)
        # Without a key nothing is remembered
        self.assertEqual(idempotency.commit(self.ctx, None, "item", 42), 42)
        self.assertIsNone(idempotency.previous(self.ctx, None, "item"))
        self.assertEqual(self.db.query(IdempotencyKey).count(), 1)

    def test_key_reused_for_something_else(self):
        idempotency.commit(self.ctx, KEY, "item", 41)
        with self.assertRaises(AppError) as raised:
            idempotency.previous(self.ctx, KEY, "recipe")
        self.assertEqual(raised.exception.code, "idempotency_key_reused")

    def test_keys_belong_to_one_person_in_one_household(self):
        idempotency.commit(self.ctx, KEY, "item", 41)
        sam = load_group_context(self.db, self.db.get(User, self.sam_id), self.gid)
        self.assertIsNone(idempotency.previous(sam, KEY, "item"))

    def test_same_key_at_the_same_time(self):
        """Two requests with one key, both past the first check: the second gets the first's entry."""
        with self.env.SessionLocal() as other:
            other.add(IdempotencyKey(group_id=self.gid, user_id=self.alex_id, key=KEY, kind="item", entity_id=41))
            other.commit()
        self.assertEqual(idempotency.commit(self.ctx, KEY, "item", 42), 41)

    def test_entry_deleted_since(self):
        def gone(_ctx, _entity_id):
            raise AppError(status.HTTP_404_NOT_FOUND, "item_not_found", "Entry not found")

        with self.assertRaises(AppError) as raised:
            idempotency.load(self.ctx, 41, gone)
        self.assertEqual((raised.exception.status_code, raised.exception.code), (409, "already_sent"))
        self.assertEqual(idempotency.load(self.ctx, 41, lambda _ctx, entity_id: entity_id), 41)


if __name__ == "__main__":
    unittest.main()
