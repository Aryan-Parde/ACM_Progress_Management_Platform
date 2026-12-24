from __future__ import annotations

from datetime import date as _date, datetime as _datetime
import re
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

UserRole = Literal["core", "mentor", "member"]
UserStatus = Literal["active", "inactive", "invited"]
MembershipType = Literal["official", "unofficial"]
_EMAIL_RE = re.compile(r"^[^@\s,;\"'<>]+@[^@\s,;\"'<>]+\.[^@\s,;\"'<>]+$")
ENROLLMENT_ID_RE = re.compile(r"^([A-Z]{2})(\d{2})([A-Z]{2,6})(\d{3})$")
PENDING_EMAIL_SUFFIX = "@pending.acm.local"


def validate_safe_http_url(value: Optional[str], *, allow_empty: bool = True) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        if allow_empty:
            return None
        raise ValueError("URL is required")
    parsed = urlparse(cleaned)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc or any(ch.isspace() for ch in cleaned):
        raise ValueError("URL must be a valid http:// or https:// address")
    return cleaned


def validate_iso_date(value: Optional[str], *, allow_empty: bool = False) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        if allow_empty:
            return None
        raise ValueError("Date is required (YYYY-MM-DD)")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", cleaned):
        raise ValueError("Date must use YYYY-MM-DD format")
    _date.fromisoformat(cleaned)
    return cleaned


def validate_iso_deadline(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    iso = cleaned.replace("Z", "+00:00")
    try:
        _datetime.fromisoformat(iso)
    except ValueError as exc:
        raise ValueError("Invalid deadline ISO datetime") from exc
    return cleaned


def validate_non_blank_password(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    if len(value.strip()) < 6:
        raise ValueError("Password must contain at least 6 non-whitespace characters")
    return value


def make_pending_email(user_id: str) -> str:
    return f"pending+{user_id}{PENDING_EMAIL_SUFFIX}"


def is_pending_email(value: Optional[str]) -> bool:
    cleaned = (value or "").strip().lower()
    return not cleaned or cleaned.endswith(PENDING_EMAIL_SUFFIX)


def _normalize_valid_email(value: str) -> str:
    cleaned = value.strip().lower()
    if not _EMAIL_RE.match(cleaned) or cleaned.endswith(PENDING_EMAIL_SUFFIX):
        raise ValueError("Invalid email address format")
    return cleaned


def _normalize_optional_email(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip().lower()
    if not cleaned:
        return None
    return _normalize_valid_email(cleaned)


_STUDY_YEAR_MAP = {
    "1": "1st",
    "1st": "1st",
    "1st year": "1st",
    "first": "1st",
    "first year": "1st",
    "2": "2nd",
    "2nd": "2nd",
    "2nd year": "2nd",
    "second": "2nd",
    "second year": "2nd",
    "3": "3rd",
    "3rd": "3rd",
    "3rd year": "3rd",
    "third": "3rd",
    "third year": "3rd",
    "4": "4th",
    "4th": "4th",
    "4th year": "4th",
    "fourth": "4th",
    "fourth year": "4th",
}


def normalize_study_year(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip().lower()
    if not cleaned:
        return None
    mapped = _STUDY_YEAR_MAP.get(cleaned)
    if not mapped:
        raise ValueError("Year must be 1st, 2nd, 3rd, or 4th")
    return mapped


def normalize_enrollment_id(value: Optional[str]) -> Optional[str]:
    """Validate and normalize a student Enrollment ID like BT25CSE027."""
    if value is None:
        return None
    cleaned = value.strip().upper()
    if not cleaned:
        return None
    match = ENROLLMENT_ID_RE.match(cleaned)
    if not match:
        raise ValueError(
            "Invalid Enrollment ID format (expected e.g. BT25CSE027: 2-letter program + 2-digit year + dept + 3-digit roll)"
        )
    yy = int(match.group(2))
    seq = int(match.group(4))
    if yy < 15 or yy > 35:
        raise ValueError("Enrollment year in Enrollment ID must be between 15 and 35")
    if seq < 1:
        raise ValueError("Student roll number in Enrollment ID must be between 001 and 999")
    return cleaned
PlatformName = Literal["LeetCode", "Codeforces", "CodeChef", "Other"]
DifficultyLevel = Literal["Easy", "Medium", "Hard"]
PotdStatus = Literal["scheduled", "published", "cancelled"]
SubmissionStatus = Literal["Not Started", "Submitted", "Submitted Manually", "Verified", "Rejected", "Late"]
LeaderboardType = Literal[
    "acm-overall",
    "leetcode",
    "codeforces",
    "codechef",
    "acm-potd",
    "most-improved",
    "most-consistent",
    "mentor-group",
]


class JsonModel(BaseModel):
    """Base Pydantic model for API request DTOs rejecting undeclared fields."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class ScoringWeights(JsonModel):
    problemSolving: float = Field(default=0.35, ge=0.0, le=1.0, allow_inf_nan=False)
    contest: float = Field(default=0.25, ge=0.0, le=1.0, allow_inf_nan=False)
    consistency: float = Field(default=0.25, ge=0.0, le=1.0, allow_inf_nan=False)
    potdParticipation: float = Field(default=0.15, ge=0.0, le=1.0, allow_inf_nan=False)


DEFAULT_SCORING_WEIGHTS: Dict[str, float] = {
    "problemSolving": 0.35,
    "contest": 0.25,
    "consistency": 0.25,
    "potdParticipation": 0.15,
}

# Mentors and Core do not solve the club POTD (that is a 1st-year member
# duty), so their overall score drops the POTD component and re-weights the
# rest around rating first, then solved volume, then consistency.
STAFF_SCORING_WEIGHTS: Dict[str, float] = {
    "contest": 0.5,
    "problemSolving": 0.3,
    "consistency": 0.2,
}

ROLE_PERMISSIONS: Dict[str, List[str]] = {
    "core": [
        "users:create",
        "users:edit",
        "users:deactivate",
        "users:invite",
        "users:promote",
        "mentors:manage",
        "assignments:manage",
        "potd:manage",
        "potd:verify",
        "potd:view",
        "potd:submit",
        "profile:view_own",
        "profile:connect_cp",
        "achievements:view",
        "analytics:club",
        "analytics:mentor",
        "analytics:member",
        "leaderboard:view",
        "settings:manage",
        "audit:view",
        "reports:export",
        "batches:manage",
        "announcements:send",
    ],
    "mentor": [
        "members:view_assigned",
        "potd:verify",
        "potd:publish_on_turn",
        "analytics:mentor_own",
        "analytics:mentee_full",
        "leaderboard:view_1st_year",
        "reports:mentor_own",
        "feedback:write",
        "announcements:send_group",
    ],
    "member": [
        "profile:view_own",
        "profile:connect_cp",
        "potd:view",
        "potd:submit",
        "achievements:view",
    ],
}

CORE_TOPICS: List[str] = [
    "Arrays",
    "Strings",
    "Two Pointers",
    "Sliding Window",
    "Binary Search",
    "Recursion & Backtracking",
    "Linked Lists",
    "Stacks & Queues",
    "Trees",
    "Heaps",
    "Graphs",
    "Dynamic Programming",
    "Greedy",
    "Bit Manipulation",
    "Number Theory",
    "Segment Trees",
]


class LoginRequest(JsonModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=6, max_length=128)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: str) -> str:
        return _normalize_valid_email(v)


class AcceptInviteRequest(JsonModel):
    inviteToken: str = Field(min_length=10, max_length=256)
    password: str = Field(min_length=6, max_length=128)
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    email: Optional[str] = Field(default=None, max_length=254)
    enrollmentId: Optional[str] = Field(default=None, max_length=32)
    year: Optional[str] = Field(default=None, max_length=20)

    @field_validator("password")
    @classmethod
    def _validate_password(cls, v: str) -> str:
        return validate_non_blank_password(v) or v

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_email(v)

    @field_validator("enrollmentId")
    @classmethod
    def _validate_enrollment_id(cls, v: Optional[str]) -> Optional[str]:
        return normalize_enrollment_id(v)

    @field_validator("year")
    @classmethod
    def _validate_year(cls, v: Optional[str]) -> Optional[str]:
        return normalize_study_year(v)


class ForgotPasswordRequest(JsonModel):
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: str) -> str:
        return _normalize_valid_email(v)


class ResetPasswordRequest(JsonModel):
    token: str = Field(min_length=8, max_length=256)
    password: str = Field(min_length=6, max_length=128)

    @field_validator("password")
    @classmethod
    def _validate_password(cls, v: str) -> str:
        return validate_non_blank_password(v) or v


class CoreResetPasswordRequest(JsonModel):
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)

    @field_validator("password")
    @classmethod
    def _validate_password(cls, v: Optional[str]) -> Optional[str]:
        return validate_non_blank_password(v)


class UpdateOwnProfileRequest(JsonModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    email: Optional[str] = Field(default=None, max_length=254)
    branch: Optional[str] = Field(default=None, min_length=2, max_length=64)
    academicYear: Optional[str] = Field(default=None, min_length=2, max_length=32)
    year: Optional[str] = Field(default=None, max_length=20)
    enrollmentId: Optional[str] = Field(default=None, max_length=32)
    avatarUrl: Optional[str] = Field(default=None, max_length=512)
    currentPassword: Optional[str] = Field(default=None, max_length=128)
    newPassword: Optional[str] = Field(default=None, min_length=6, max_length=128)

    @field_validator("newPassword")
    @classmethod
    def _validate_new_password(cls, v: Optional[str]) -> Optional[str]:
        return validate_non_blank_password(v)

    @field_validator("avatarUrl")
    @classmethod
    def _validate_avatar_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_http_url(v, allow_empty=True)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_email(v)

    @field_validator("enrollmentId")
    @classmethod
    def _validate_enrollment_id(cls, v: Optional[str]) -> Optional[str]:
        return normalize_enrollment_id(v)

    @field_validator("year")
    @classmethod
    def _validate_year(cls, v: Optional[str]) -> Optional[str]:
        return normalize_study_year(v)


class CreateUserRequest(JsonModel):
    name: str = Field(min_length=2, max_length=120)
    email: Optional[str] = Field(default=None, max_length=254)
    rollNumber: Optional[str] = Field(default=None, max_length=64)
    enrollmentId: Optional[str] = Field(default=None, max_length=32)
    role: UserRole = "member"
    branch: str = Field(min_length=2, max_length=64)
    academicYear: str = Field(min_length=2, max_length=32)
    year: Optional[str] = Field(default=None, max_length=20)
    semester: Optional[str] = Field(default=None, max_length=64)
    mentorId: Optional[str] = Field(default=None, max_length=128)
    membershipType: Optional[MembershipType] = None
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    specialization: Optional[List[str]] = None
    title: Optional[str] = Field(default=None, max_length=120)

    @field_validator("password")
    @classmethod
    def _validate_password(cls, v: Optional[str]) -> Optional[str]:
        return validate_non_blank_password(v)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: Optional[str]) -> Optional[str]:
        return _normalize_optional_email(v)

    @field_validator("enrollmentId")
    @classmethod
    def _validate_enrollment_id(cls, v: Optional[str]) -> Optional[str]:
        return normalize_enrollment_id(v)

    @field_validator("year")
    @classmethod
    def _validate_year(cls, v: Optional[str]) -> Optional[str]:
        return normalize_study_year(v)


class PatchUserRequest(JsonModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    branch: Optional[str] = Field(default=None, min_length=2, max_length=64)
    academicYear: Optional[str] = Field(default=None, min_length=2, max_length=32)
    year: Optional[str] = Field(default=None, max_length=20)
    semester: Optional[str] = Field(default=None, max_length=64)
    rollNumber: Optional[str] = Field(default=None, max_length=64)
    enrollmentId: Optional[str] = Field(default=None, max_length=32)
    membershipType: Optional[MembershipType] = None
    status: Optional[UserStatus] = None
    title: Optional[str] = Field(default=None, max_length=120)

    @field_validator("enrollmentId")
    @classmethod
    def _validate_enrollment_id(cls, v: Optional[str]) -> Optional[str]:
        return normalize_enrollment_id(v)

    @field_validator("year")
    @classmethod
    def _validate_year(cls, v: Optional[str]) -> Optional[str]:
        return normalize_study_year(v)


class DemoteCoreRequest(JsonModel):
    targetRole: Literal["mentor", "member"] = "member"


class AssignMentorRequest(JsonModel):
    memberId: str = Field(min_length=1, max_length=128)
    mentorId: str = Field(min_length=1, max_length=128)
    semester: str = Field(default="Fall 2026", max_length=64)
    academicYear: str = Field(default="2026", max_length=32)
    reason: str = Field(default="Mentor assignment update", max_length=300)


class FeedbackRequest(JsonModel):
    memberId: str = Field(min_length=1, max_length=128)
    message: str = Field(min_length=3, max_length=2000)
    focusTopics: List[str] = Field(default_factory=list)


class ConnectProfilesRequest(JsonModel):
    github: Optional[str] = Field(default=None, max_length=100)
    tensortonic: Optional[str] = Field(default=None, max_length=100)
    kaggle: Optional[str] = Field(default=None, max_length=100)
    leetcode: Optional[str] = Field(default=None, max_length=100)
    codestudio: Optional[str] = Field(default=None, max_length=100)
    geeksforgeeks: Optional[str] = Field(default=None, max_length=100)
    interviewbit: Optional[str] = Field(default=None, max_length=100)
    codechef: Optional[str] = Field(default=None, max_length=100)
    codeforces: Optional[str] = Field(default=None, max_length=100)
    hackerrank: Optional[str] = Field(default=None, max_length=100)
    hackerearth: Optional[str] = Field(default=None, max_length=100)
    atcoder: Optional[str] = Field(default=None, max_length=100)
    algomaster: Optional[str] = Field(default=None, max_length=100)
    reason: Optional[str] = Field(default=None, max_length=300)


class ReviewProfileRequest(JsonModel):
    decision: Literal["approved", "rejected"]
    comment: Optional[str] = Field(default=None, max_length=300)


class CreatePotdRequest(JsonModel):
    date: str
    title: str = Field(min_length=2, max_length=200)
    platform: PlatformName
    url: str = Field(max_length=1000)
    difficulty: str = Field(min_length=1, max_length=32)
    topics: List[str] = Field(min_length=1)
    description: Optional[str] = Field(default=None, max_length=4000)
    hints: List[str] = Field(default_factory=list)
    deadline: Optional[str] = Field(default=None, max_length=64)
    status: PotdStatus = "published"

    @field_validator("date")
    @classmethod
    def _validate_date(cls, v: str) -> str:
        return validate_iso_date(v) or v

    @field_validator("url")
    @classmethod
    def _validate_url(cls, v: str) -> str:
        return validate_safe_http_url(v, allow_empty=False) or v

    @field_validator("deadline")
    @classmethod
    def _validate_deadline(cls, v: Optional[str]) -> Optional[str]:
        return validate_iso_deadline(v)


class PatchPotdRequest(JsonModel):
    status: Optional[PotdStatus] = None
    title: Optional[str] = Field(default=None, min_length=2, max_length=200)
    url: Optional[str] = Field(default=None, max_length=1000)
    difficulty: Optional[str] = Field(default=None, min_length=1, max_length=32)
    topics: Optional[List[str]] = None
    description: Optional[str] = Field(default=None, max_length=4000)
    hints: Optional[List[str]] = None
    deadline: Optional[str] = Field(default=None, max_length=64)

    @field_validator("url")
    @classmethod
    def _validate_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_http_url(v, allow_empty=False)

    @field_validator("deadline")
    @classmethod
    def _validate_deadline(cls, v: Optional[str]) -> Optional[str]:
        return validate_iso_deadline(v)


class UpdateRotationRequest(JsonModel):
    anchorDate: Optional[str] = None
    mentorOrder: List[str] = Field(min_length=1)
    overrides: Optional[Dict[str, str]] = None

    @field_validator("anchorDate")
    @classmethod
    def _validate_anchor(cls, v: Optional[str]) -> Optional[str]:
        return validate_iso_date(v, allow_empty=True)


class SubmitPotdRequest(JsonModel):
    potdId: str = Field(min_length=1, max_length=128)
    date: str
    proofUrl: Optional[str] = Field(default=None, max_length=1000)
    notes: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("date")
    @classmethod
    def _validate_date(cls, v: str) -> str:
        return validate_iso_date(v) or v

    @field_validator("proofUrl")
    @classmethod
    def _validate_proof_url(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_http_url(v, allow_empty=True)


class VerifyPotdRequest(JsonModel):
    memberId: str = Field(min_length=1, max_length=128)
    submissionId: str = Field(min_length=1, max_length=128)
    decision: Literal["Verified", "Rejected"]
    comment: Optional[str] = Field(default=None, max_length=1000)


class PotdFeedbackRequest(JsonModel):
    memberId: str = Field(min_length=1, max_length=128)
    submissionId: str = Field(min_length=1, max_length=128)
    feedback: str = Field(min_length=1, max_length=2000)

    @field_validator("feedback")
    @classmethod
    def _clean_feedback(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Feedback cannot be blank")
        return cleaned


class AnnounceRequest(JsonModel):
    title: str = Field(min_length=2, max_length=160)
    message: str = Field(min_length=3, max_length=4000)
    recipientId: str = Field(default="all", min_length=1, max_length=128)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, v: Any) -> str:
        text = str(v or "").strip()
        if len(text) < 2:
            raise ValueError("Title must be at least 2 characters")
        return text

    @field_validator("message", mode="before")
    @classmethod
    def _clean_message(cls, v: Any) -> str:
        text = str(v or "").strip()
        if len(text) < 3:
            raise ValueError("Message must be at least 3 characters")
        return text


class AdminNoticeRequest(JsonModel):
    title: str = Field(min_length=2, max_length=160)
    message: str = Field(min_length=3, max_length=4000)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, v: Any) -> str:
        text = str(v or "").strip()
        if len(text) < 2:
            raise ValueError("Notice title must be at least 2 characters")
        return text

    @field_validator("message", mode="before")
    @classmethod
    def _clean_message(cls, v: Any) -> str:
        text = str(v or "").strip()
        if len(text) < 3:
            raise ValueError("Notice message must be at least 3 characters")
        return text


class SettingsPatchRequest(JsonModel):
    clubName: Optional[str] = Field(default=None, min_length=2, max_length=160)
    chapterName: Optional[str] = Field(default=None, min_length=2, max_length=160)
    scoringWeights: Optional[ScoringWeights] = None
    mentorPermissions: Optional[Dict[str, bool]] = None
    integrationsEnabled: Optional[Dict[str, bool]] = None
    activeBatchId: Optional[str] = Field(default=None, max_length=128)


class BatchRequest(JsonModel):
    name: str = Field(min_length=2, max_length=120)
    academicYear: str = Field(min_length=2, max_length=32)
    semester: str = Field(min_length=2, max_length=64)
    startDate: str = Field(min_length=4, max_length=32)
    endDate: str = Field(min_length=4, max_length=32)
    active: bool = True

    @field_validator("startDate", "endDate")
    @classmethod
    def _validate_dates(cls, v: str) -> str:
        return validate_iso_date(v) or v

    @model_validator(mode="after")
    def _validate_range(self) -> "BatchRequest":
        if self.startDate > self.endDate:
            raise ValueError("startDate must be on or before endDate")
        return self


class SyncContestsRequest(JsonModel):
    date: Optional[str] = Field(default=None, max_length=32)
    platform: Optional[str] = Field(default=None, max_length=32)
    contestId: Optional[str] = Field(default=None, max_length=256)
