"""The swap of a model's table in `dbt-adapters`' order (`macros/materializations/models/table.sql`,
1.24.6, lines 30-59): the new table is built beside, the old one renamed aside, the new one renamed
to the name, the old one dropped. dbt-athena 1.11.2 drops and creates in place on `S3 Tables`
(`table/table.sql:102-107`), so the task renames by the `S3 Tables` API after the build.

A rename erases the table's Lake Formation grants, so each rename to the published name is followed
by the readers' marks, as dbt's `apply_grants` follows its rename (`table.sql:47-51`)."""

from __future__ import annotations

import typing as t
from collections.abc import Callable, Sequence

from botocore.exceptions import BotoCoreError, ClientError

from conexus_extraction.update import Athena, UpdateFailed

# A lake table's name starts with a letter (`LAKE_TABLE_NAME_PATTERN`), so none takes these.
CANDIDATE = "0n_"
ASIDE = "0v_"

Log = Callable[..., None]

# `BatchGrantPermissions` takes 20 entries (boto3 `lakeformation`).
BATCH = 20
PERMISSIONS = ["SELECT", "DESCRIBE"]


def candidate(table: str) -> str:
    return f"{CANDIDATE}{table}"


class SwapFailed(Exception):
    """`args[0]` names the failure's type, never AWS's sentence."""


FAILURES = (BotoCoreError, ClientError, UpdateFailed, SwapFailed)


class Marks:
    """The readers' conditional grants on one table, through a `lakeformation` client that runs as
    the treater role, which holds the grant option on the areas. Lake Formation takes a conditional
    grant only for `<account>:IAMPrincipals`, and answers a refusal inside an HTTP 200."""

    def __init__(self, client: t.Any, bucket_arn: str) -> None:
        _, _, _, _, account, resource = bucket_arn.split(":", 5)
        self._client = client
        self._account = account
        self._catalog = f"{account}:s3tablescatalog/{resource.removeprefix('bucket/')}"

    def granted(self, layer: str, table: str, marks: Sequence[str]) -> None:
        """Raises `SwapFailed` with the code of the first entry Lake Formation refused."""
        entries = [
            {
                "Id": str(number),
                "Principal": {"DataLakePrincipalIdentifier": f"{self._account}:IAMPrincipals"},
                "Resource": {
                    "Table": {"CatalogId": self._catalog, "DatabaseName": layer, "Name": table}
                },
                "Permissions": PERMISSIONS,
                "Condition": {"Expression": mark},
            }
            for number, mark in enumerate(marks)
        ]
        for start in range(0, len(entries), BATCH):
            answer = self._client.batch_grant_permissions(Entries=entries[start : start + BATCH])
            refused = answer.get("Failures", [])
            if refused:
                raise SwapFailed(str(refused[0].get("Error", {}).get("ErrorCode", "unknown")))


class Swap:
    """The renames and drops of one lake's tables: `s3tables` renames, Athena drops (F14)."""

    def __init__(
        self, tables: t.Any, athena: Athena, bucket_arn: str, grants: Marks | None = None
    ) -> None:
        self._tables = tables
        self._athena = athena
        self._bucket = bucket_arn
        self._grants = grants

    def recovered(self, layer: str, table: str, marks: Sequence[str], log: Log) -> None:
        """What a task that died mid-swap left: the old table back under its name, or dropped
        beside a new one. Run before the build, so a model's reader finds its table."""
        aside = self._token(layer, ASIDE + table)
        if aside is None:
            return
        if self._token(layer, table) is None:
            self._renamed(layer, ASIDE + table, table, aside)
            self._marked(layer, table, marks, log)
        else:
            self._dropped(layer, ASIDE + table)

    def swapped(self, layer: str, table: str, marks: Sequence[str], log: Log) -> None:
        """Raises `SwapFailed` with the published table as it was; a refused drop of the old
        table after the swap only prints, and the next run's `recovered` drops it. The marks go
        on the new table before the drop; a refused grant only prints, and the Hub's reconcile
        asked at the run's close makes it again."""
        try:
            old = self._token(layer, table)
            if old is not None:
                self._renamed(layer, table, ASIDE + table, old)
        except FAILURES as error:
            raise SwapFailed(type(error).__name__) from error
        try:
            new = self._token(layer, candidate(table))
            if new is None:
                raise SwapFailed("NotFoundException")
            self._renamed(layer, candidate(table), table, new)
        except FAILURES as error:
            # A reply lost after the rename leaves the new table published and the replay's 404.
            if not self._published(layer, table):
                if old is not None:
                    self._back(layer, table, marks, log)
                raise SwapFailed(type(error).__name__) from error
        self._marked(layer, table, marks, log)
        try:
            self._dropped(layer, ASIDE + table)
        except FAILURES as error:
            log("TREAT_SWAP_DROP_FAILED", table=f"{layer}.{table}", error=type(error).__name__)

    def discarded(self, layer: str, table: str, log: Log) -> None:
        """A candidate that will not be published; one left behind goes at the next build."""
        try:
            self._dropped(layer, candidate(table))
        except FAILURES as error:
            log("TREAT_CANDIDATE_DROP_FAILED", table=f"{layer}.{table}", error=type(error).__name__)

    def _back(self, layer: str, table: str, marks: Sequence[str], log: Log) -> None:
        try:
            aside = self._token(layer, ASIDE + table)
            if aside is not None:
                self._renamed(layer, ASIDE + table, table, aside)
                self._marked(layer, table, marks, log)
        except FAILURES as error:
            log("TREAT_SWAP_BACK_FAILED", table=f"{layer}.{table}", error=type(error).__name__)

    def _marked(self, layer: str, table: str, marks: Sequence[str], log: Log) -> None:
        if self._grants is None or not marks:
            return
        try:
            self._grants.granted(layer, table, marks)
            log("TREAT_MARKS_APPLIED", table=f"{layer}.{table}", count=len(marks))
        except FAILURES as error:
            code = error.args[0] if isinstance(error, SwapFailed) else type(error).__name__
            log("TREAT_MARKS_FAILED", table=f"{layer}.{table}", error=code)

    def _published(self, layer: str, table: str) -> bool:
        """The candidate is gone and the table stands: the second rename happened."""
        try:
            return (
                self._token(layer, candidate(table)) is None
                and self._token(layer, table) is not None
            )
        except FAILURES:
            return False

    def _token(self, layer: str, table: str) -> str | None:
        """The table's version, which the rename sends so it renames that version only."""
        try:
            found = self._tables.get_table(tableBucketARN=self._bucket, namespace=layer, name=table)
        except self._tables.exceptions.NotFoundException:
            return None
        token: str = found["versionToken"]
        return token

    def _renamed(self, layer: str, table: str, name: str, token: str) -> None:
        self._tables.rename_table(
            tableBucketARN=self._bucket,
            namespace=layer,
            name=table,
            newName=name,
            versionToken=token,
        )

    def _dropped(self, layer: str, table: str) -> None:
        # Athena's DDL reads a name that starts with a digit only between backticks.
        self._athena.run(f"DROP TABLE IF EXISTS `{table}`", database=layer)
