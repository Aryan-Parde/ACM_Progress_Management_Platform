from .admin import router as admin_router
from .analytics import router as analytics_router
from .auth import router as auth_router
from .leaderboard import router as leaderboard_router
from .mentors import router as mentors_router
from .notifications import achieve_router as achievements_router
from .notifications import notif_router as notifications_router
from .potd import router as potd_router
from .profiles import router as profiles_router
from .users import router as users_router

__all__ = [
    "auth_router",
    "users_router",
    "mentors_router",
    "profiles_router",
    "potd_router",
    "analytics_router",
    "leaderboard_router",
    "notifications_router",
    "achievements_router",
    "admin_router",
]
