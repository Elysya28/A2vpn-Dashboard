from fastapi import APIRouter
from . import (
    admin,
    backup,
    cf_monitor,
    core,
    groups,
    node,
    server,
    ssh_payloads,
    subscription, 
    system, 
    telegram_settings,
    user_template, 
    user,
    home,
)

api_router = APIRouter()

routers = [
    admin.router,
    backup.router,
    cf_monitor.router,
    core.router,
    groups.router,
    node.router,
    server.router,
    ssh_payloads.router,
    subscription.router,
    system.router,
    telegram_settings.router,
    user_template.router,
    user.router,
    home.router,
]

for router in routers:
    api_router.include_router(router)

__all__ = ["api_router"]