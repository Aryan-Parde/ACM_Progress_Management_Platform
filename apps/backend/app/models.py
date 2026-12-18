from __future__ import annotations

import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator

UserRole = Literal["core", "mentor", "member"]
UserStatus = Literal["active", "inactive", "invited"]
MembershipType = Literal["official", "unofficial"]
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ENROLLMENT_ID_RE = re.compile(r"^([A-Z]{2})(\d{2})([A-Z]{2,6})(\d{3})$")
PENDING_EMAIL_SUFFIX = "@pending.acm.local"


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
    """Base Pydantic model preserving extra fields from JSON storage files."""

    model_config = ConfigDict(extra="allow", populate_by_name=True)


class ScoringWeights(JsonModel):
    problemSolving: float = 0.35
    contest: float = 0.25
    consistency: float = 0.25
    potdParticipation: float = 0.15


DEFAULT_SCORING_WEIGHTS: Dict[str, float] = {
    "problemSolving": 0.35,
    "contest": 0.25,
    "consistency": 0.25,
    "potdParticipation": 0.15,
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
    email: str
    password: str = Field(min_length=6)

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: str) -> str:
        return _normalize_valid_email(v)


class AcceptInviteRequest(JsonModel):
    inviteToken: str = Field(min_length=10)
    password: str = Field(min_length=6)
    name: Optional[str] = Field(default=None, min_length=2)
    email: Optional[str] = None
    enrollmentId: Optional[str] = None
    year: Optional[str] = None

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
    email: str

    @field_validator("email")
    @classmethod
    def _validate_email(cls, v: str) -> str:
        return _normalize_valid_email(v)


class ResetPasswordRequest(JsonModel):
    token: str = Field(min_length=8)
    password: str = Field(min_length=6)


class CoreResetPasswordRequest(JsonModel):
    password: Optional[str] = Field(default=None, min_length=6)


class UpdateOwnProfileRequest(JsonModel):
    name: Optional[str] = Field(default=None, min_length=2)
    email: Optional[str] = None
    branch: Optional[str] = Field(default=None, min_length=2)
    academicYear: Optional[str] = Field(default=None, min_length=2)
    year: Optional[str] = None
    enrollmentId: Optional[str] = None
    avatarUrl: Optional[str] = None
    currentPassword: Optional[str] = None
    newPassword: Optional[str] = Field(default=None, min_length=6)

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
    name: str = Field(min_length=2)
    email: Optional[str] = None
    rollNumber: Optional[str] = None
    enrollmentId: Optional[str] = None
    role: UserRole = "member"
    branch: str = Field(min_length=2)
    academicYear: str = Field(min_length=2)
    year: Optional[str] = None
    semester: Optional[str] = None
    mentorId: Optional[str] = None
    membershipType: Optional[MembershipType] = None
    password: Optional[str] = Field(default=None, min_length=6)
    specialization: Optional[List[str]] = None
    title: Optional[str] = None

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
    name: Optional[str] = Field(default=None, min_length=2)
    branch: Optional[str] = Field(default=None, min_length=2)
    academicYear: Optional[str] = Field(default=None, min_length=2)
    year: Optional[str] = None
    semester: Optional[str] = None
    rollNumber: Optional[str] = None
    enrollmentId: Optional[str] = None
    membershipType: Optional[MembershipType] = None
    status: Optional[UserStatus] = None
    title: Optional[str] = None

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
    memberId: str = Field(min_length=1)
    mentorId: str = Field(min_length=1)
    semester: str = "Fall 2026"
    academicYear: str = "2026"
    reason: str = "Mentor assignment update"


class FeedbackRequest(JsonModel):
    memberId: str = Field(min_length=1)
    message: str = Field(min_length=3)
    focusTopics: List[str] = Field(default_factory=list)


class ConnectProfilesRequest(JsonModel):
    github: Optional[str] = Field(default=None, max_length=100)
    tensortonic: Optional[str] = Field(default=None, max_length=100)
    kaggle: Optional[str] = Field(default=None, max_length=100)
    leetcode: Optional[str] = None
    codestudio: Optional[str] = Field(default=None, max_length=100)
    geeksforgeeks: Optional[str] = Field(default=None, max_length=100)
    interviewbit: Optional[str] = Field(default=None, max_length=100)
    codechef: Optional[str] = None
    codeforces: Optional[str] = None
    hackerrank: Optional[str] = Field(default=None, max_length=100)
    hackerearth: Optional[str] = Field(default=None, max_length=100)
    atcoder: Optional[str] = Field(default=None, max_length=100)
    algomaster: Optional[str] = Field(default=None, max_length=100)
    reason: Optional[str] = Field(default=None, max_length=300)


class ReviewProfileRequest(JsonModel):
    decision: Literal["approved", "rejected"]
    comment: Optional[str] = Field(default=None, max_length=300)


class CreatePotdRequest(JsonModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    title: str = Field(min_length=2)
    platform: PlatformName
    url: str = Field(pattern=r"^https?://.+")
    difficulty: str = Field(min_length=1)
    topics: List[str] = Field(min_length=1)
    description: Optional[str] = None
    hints: List[str] = Field(default_factory=list)
    deadline: Optional[str] = None
    status: PotdStatus = "published"


class PatchPotdRequest(JsonModel):
    status: Optional[PotdStatus] = None
    title: Optional[str] = Field(default=None, min_length=2)
    url: Optional[str] = Field(default=None, pattern=r"^https?://.+")
    difficulty: Optional[str] = Field(default=None, min_length=1)
    topics: Optional[List[str]] = None
    description: Optional[str] = None
    hints: Optional[List[str]] = None
    deadline: Optional[str] = None


class UpdateRotationRequest(JsonModel):
    anchorDate: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    mentorOrder: List[str] = Field(min_length=1)
    overrides: Optional[Dict[str, str]] = None


class SubmitPotdRequest(JsonModel):
    potdId: str = Field(min_length=1)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    proofUrl: Optional[str] = None
    notes: Optional[str] = None


class VerifyPotdRequest(JsonModel):
    memberId: str = Field(min_length=1)
    submissionId: str = Field(min_length=1)
    decision: Literal["Verified", "Rejected"]
    comment: Optional[str] = None


class PotdFeedbackRequest(JsonModel):
    memberId: str = Field(min_length=1)
    submissionId: str = Field(min_length=1)
    feedback: str = Field(min_length=1)


class AnnounceRequest(JsonModel):
    title: str = Field(min_length=2)
    message: str = Field(min_length=3)
    recipientId: str = "all"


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
    clubName: Optional[str] = Field(default=None, min_length=2)
    chapterName: Optional[str] = Field(default=None, min_length=2)
    scoringWeights: Optional[ScoringWeights] = None
    mentorPermissions: Optional[Dict[str, Any]] = None
    integrationsEnabled: Optional[Dict[str, bool]] = None
    activeBatchId: Optional[str] = None


class BatchRequest(JsonModel):
    name: str = Field(min_length=2)
    academicYear: str = Field(min_length=2)
    semester: str = Field(min_length=2)
    startDate: str = Field(min_length=4)
    endDate: str = Field(min_length=4)
    active: bool = True


class SyncContestsRequest(JsonModel):
    date: Optional[str] = None
    platform: Optional[str] = None
    contestId: Optional[str] = None
