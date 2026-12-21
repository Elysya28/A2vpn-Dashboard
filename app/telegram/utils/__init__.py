from app.telegram.utils import custom_filters


def setup(bot_instance=None) -> None:
    if bot_instance is not None:
        custom_filters.setup(bot_instance)
