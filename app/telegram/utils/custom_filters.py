from telebot import types
from telebot.custom_filters import AdvancedCustomFilter

from app.utils.telegram_settings import get_bot_credentials
from config import TELEGRAM_ADMIN_ID


def get_authorized_admin_ids() -> set[int]:
    _, _, admin_ids, _ = get_bot_credentials()
    allowed = set(admin_ids)
    allowed.update(TELEGRAM_ADMIN_ID or [])
    return allowed


class IsAdminFilter(AdvancedCustomFilter):
    key = "is_admin"

    def check(self, message, expected):
        allowed = get_authorized_admin_ids()
        if isinstance(message, types.CallbackQuery):
            uid = message.from_user.id if message.from_user else 0
        else:
            uid = (
                message.from_user.id
                if getattr(message, "from_user", None)
                else (message.chat.id if getattr(message, "chat", None) else 0)
            )
        is_allowed = uid in allowed
        return is_allowed if expected else not is_allowed


def cb_query_equals(text: str):
    return lambda query: (query.data or "") == text


def cb_query_startswith(text: str):
    return lambda query: (query.data or "").startswith(text)


def setup(bot_instance) -> None:
    bot_instance.add_custom_filter(IsAdminFilter())
