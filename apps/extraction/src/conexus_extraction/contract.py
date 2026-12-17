from __future__ import annotations

import itertools
import json
import re
import typing as t
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

PROJECT = Path(__file__).parents[2]
_SCHEMA = json.loads((PROJECT / "contract" / "copy-task.schema.json").read_text())
_SPEC = Draft202012Validator(_SCHEMA["spec"], format_checker=FormatChecker())
_RESULT = Draft202012Validator(_SCHEMA["result"], format_checker=FormatChecker())
_PUBLISH = Draft202012Validator(_SCHEMA["publish"], format_checker=FormatChecker())
_TREAT = json.loads((PROJECT / "contract" / "treat-task.schema.json").read_text())
_TREAT_SPEC = Draft202012Validator(_TREAT["spec"], format_checker=FormatChecker())
_TREAT_RESULT = Draft202012Validator(_TREAT["result"], format_checker=FormatChecker())
_ADDRESS = ("runId", "attempt", "resultObject")
_REPLY_ADDRESS = Draft202012Validator(
    {
        "type": "object",
        "required": list(_ADDRESS),
        "properties": {name: _TREAT["spec"]["properties"][name] for name in _ADDRESS},
    },
    format_checker=FormatChecker(),
)


class SpecTable(t.TypedDict):
    source: str
    name: str
    whole: bool
    mayEmpty: t.NotRequired[bool]


class Lake(t.TypedDict):
    bucketArn: str
    region: str


# `from` is a keyword, so the window's first day takes the functional form.
Since = t.TypedDict("Since", {"column": str, "from": str})


class PublishTable(t.TypedDict):
    lake: str
    schema: str
    table: str
    shadow: str
    columns: list[str]
    since: Since | None


class PublishPlan(t.TypedDict):
    tables: list[PublishTable]


class Publish(t.TypedDict):
    database: str
    plan: str


class DirectReach(t.TypedDict):
    kind: t.Literal["DIRECT"]


class BridgeReach(t.TypedDict):
    kind: t.Literal["CLOUDFLARE"]
    hostname: str


Reach = DirectReach | BridgeReach


class KitSource(t.TypedDict):
    kind: t.Literal["KIT"]


class DatabaseSource(t.TypedDict):
    kind: t.Literal["DATABASE"]
    dialect: str
    reach: Reach


Source = KitSource | DatabaseSource


class Spec(t.TypedDict):
    version: t.Literal[1]
    runId: str
    attempt: int
    order: int
    companyId: str
    connector: str
    connectionId: str
    account: str | None
    startDate: str | None
    credential: dict[str, str]
    tables: list[SpecTable]
    lake: Lake
    resultObject: str
    publish: Publish | None
    source: t.NotRequired[Source]
    discover: t.NotRequired[bool]


class SystemMessage(t.TypedDict):
    status: int | None
    code: str | None
    message: str | None


class Complete(t.TypedDict):
    kind: t.Literal["COMPLETE"]


class Places(t.TypedDict):
    precision: int
    scale: int


class ColumnKind(t.TypedDict):
    type: t.Literal["text", "numeric", "bigint", "date", "timestamp", "boolean", "binary"]
    decimal: Places | None


# `from` is a keyword, so the column's type before takes the functional form.
ChangedColumn = t.TypedDict("ChangedColumn", {"name": str, "from": ColumnKind, "to": ColumnKind})


class Failed(t.TypedDict):
    kind: t.Literal["ERROR"]
    code: str
    table: str | None
    system: SystemMessage | None
    column: t.NotRequired[ChangedColumn | None]


class Interrupted(t.TypedDict):
    kind: t.Literal["INTERRUPTED"]


class TableTimes(t.TypedDict):
    startedAt: str | None
    endedAt: str | None


class Totals(t.TypedDict):
    before: int
    after: int
    lake: int


class TableSize(t.TypedDict, total=False):
    """The applied table's size in the lake; absent for a table the round did not apply."""

    bytes: int | None


class TableCounts(TableTimes, TableSize):
    name: str
    read: int
    written: int
    rounded: int
    rows: int | None
    whole: bool
    applied: bool
    totals: t.NotRequired[Totals | None]


class Allocated(t.TypedDict):
    vcpu: float
    memoryMib: int


class Peak(t.TypedDict):
    vcpu: float
    memoryMib: int


class Machine(t.TypedDict):
    allocated: Allocated
    peak: Peak
    everySeconds: int
    samples: list[list[float]]


class Discovered(t.TypedDict):
    """A table the login reads and its key, as the database says it."""

    source: str
    key: list[str]


class Result(t.TypedDict):
    type: t.Literal["RESULT"]
    version: t.Literal[1]
    runId: str
    attempt: int
    outcome: Complete | Failed | Interrupted
    tables: list[TableCounts]
    discovered: t.NotRequired[list[Discovered]]
    machine: t.NotRequired[Machine | None]


TableState = t.Literal["QUEUED", "COPYING", "COPIED", "UPDATING", "FAILED"]


class TableProgress(TableTimes):
    state: TableState
    read: int
    name: str


class Progress(t.TypedDict):
    tables: list[TableProgress]


Level = t.Literal["BLOCK", "WARN"]


class NotNull(t.TypedDict):
    id: str
    level: Level
    kind: t.Literal["NOT_NULL"]
    column: str


class Unique(t.TypedDict):
    id: str
    level: Level
    kind: t.Literal["UNIQUE"]
    columns: list[str]


class AcceptedValues(t.TypedDict):
    id: str
    level: Level
    kind: t.Literal["ACCEPTED_VALUES"]
    column: str
    values: list[str]


class Published(t.TypedDict):
    layer: t.Literal["silver", "gold"]
    table: str
    column: str


class Relationship(t.TypedDict):
    id: str
    level: Level
    kind: t.Literal["RELATIONSHIP"]
    column: str
    to: Published


class Measure(t.TypedDict):
    kind: t.Literal["COUNT", "SUM"]
    column: t.NotRequired[str]


class Match(t.TypedDict):
    id: str
    level: Level
    kind: t.Literal["MATCH"]
    measure: Measure
    control: str


TreatTest = NotNull | Unique | AcceptedValues | Relationship | Match


class Read(t.TypedDict):
    """A table name in the model's SQL: the Hub parser's positions, which equal UTF-16 units for
    every SQL the Hub accepts."""

    start: int
    end: int
    model: str


class TreatModel(t.TypedDict):
    name: str
    layer: t.Literal["silver", "gold"]
    table: str
    sql: str
    after: list[str]
    tests: list[TreatTest]
    reads: list[Read]


class TreatSpec(t.TypedDict):
    version: t.Literal[1]
    runId: str
    attempt: int
    companyId: str
    lake: Lake
    resultObject: str
    models: list[TreatModel]
    select: list[str]


class ReplyAddress(t.TypedDict):
    runId: str
    attempt: int
    resultObject: str


class TreatError(t.TypedDict):
    kind: t.Literal["ERROR"]
    code: t.Literal["TREAT_SPEC_INVALID", "TREAT_ENGINE_FAILED"]


class Passed(t.TypedDict):
    id: str
    outcome: t.Literal["PASS"]


class Failing(t.TypedDict):
    id: str
    outcome: t.Literal["FAIL"]
    failures: int


class Errored(t.TypedDict):
    id: str
    outcome: t.Literal["ERROR"]


TestEnd = Passed | Failing | Errored


class Built(t.TypedDict):
    name: str
    status: t.Literal["BUILT"]
    rows: int
    bytes: int | None
    tests: list[TestEnd]


class Held(t.TypedDict):
    name: str
    status: t.Literal["HELD"]
    tests: list[TestEnd]


class ModelFailed(t.TypedDict):
    name: str
    status: t.Literal["FAILED"]
    failure: str
    line: int | None


class Skipped(t.TypedDict):
    name: str
    status: t.Literal["SKIPPED"]


ModelEnd = Built | Held | ModelFailed | Skipped


class TreatResult(t.TypedDict):
    type: t.Literal["TREAT_RESULT"]
    version: t.Literal[1]
    runId: str
    attempt: int
    outcome: Complete | TreatError
    models: list[ModelEnd]


class SpecInvalid(Exception):
    pass


def _parsed(text: str, schema: Draft202012Validator) -> object:
    try:
        value = json.loads(text)
    except json.JSONDecodeError:
        raise SpecInvalid("not JSON") from None
    wrong = next(iter(schema.iter_errors(value)), None)
    if wrong is not None:
        raise SpecInvalid(str(wrong.absolute_path[0]) if wrong.absolute_path else "(root)")
    return value


DIRECT_PORT = "5432"
_PORT = re.compile(r"[1-9]\d{0,4}")
_LOGIN = {"host", "port", "database", "user", "password"}
_BRIDGE_TOKEN = {"bridge_client_id", "bridge_client_secret"}


def parse_spec(text: str) -> Spec:
    spec = t.cast("Spec", _parsed(text, _SPEC))
    if not spec["tables"] and spec.get("discover") is not True:
        raise SpecInvalid("tables")
    source = spec.get("source")
    if source is not None and source["kind"] == "DATABASE" and not _login_fits(spec, source):
        raise SpecInvalid("credential")
    return spec


def _login_fits(spec: Spec, source: DatabaseSource) -> bool:
    """The `credential` of a database source, as `lake-task.ts` refines it: a bridge brings its
    machine token and any port; the internet brings none and leaves by 5432."""
    login = spec["credential"]
    tokens = _BRIDGE_TOKEN & login.keys()
    port = login.get("port", "")
    return (
        _LOGIN <= login.keys() <= _LOGIN | _BRIDGE_TOKEN
        and bool(login["database"] and login["user"])
        and _PORT.fullmatch(port) is not None
        and int(port) <= 65535
        and (
            tokens == _BRIDGE_TOKEN
            if source["reach"]["kind"] == "CLOUDFLARE"
            else port == DIRECT_PORT and not tokens
        )
    )


def parse_publish_plan(text: str) -> PublishPlan:
    return t.cast("PublishPlan", _parsed(text, _PUBLISH))


def parse_treat_spec(text: str) -> TreatSpec:
    spec = t.cast("TreatSpec", _parsed(text, _TREAT_SPEC))
    names = {model["name"] for model in spec["models"]}
    read = {name for model in spec["models"] for name in model["after"]}
    if len(names) < len(spec["models"]) or not read <= names:
        raise SpecInvalid("models")
    if not names.issuperset(spec["select"]):
        raise SpecInvalid("select")
    if not all(_reads_in(model) for model in spec["models"]):
        raise SpecInvalid("reads")
    return spec


def _reads_in(model: TreatModel) -> bool:
    """As `treat-task.ts` refines them: inside the SQL, apart, each naming a model of `after`."""
    length = len(model["sql"].encode("utf-16-le")) // 2
    spans = sorted((read["start"], read["end"]) for read in model["reads"])
    apart = all(end <= start for (_, end), (start, _) in itertools.pairwise(spans))
    inside = all(start < end <= length for start, end in spans)
    return apart and inside and all(read["model"] in model["after"] for read in model["reads"])


def reply_address(text: str) -> ReplyAddress | None:
    try:
        return t.cast("ReplyAddress", _parsed(text, _REPLY_ADDRESS))
    except SpecInvalid:
        return None


def checked(result: Result) -> Result:
    _RESULT.validate(result)
    return result


def checked_treat(result: TreatResult) -> TreatResult:
    _TREAT_RESULT.validate(result)
    return result
