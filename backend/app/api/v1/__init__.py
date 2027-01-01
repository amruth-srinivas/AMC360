from fastapi import APIRouter

from app.api.v1 import (
    approvals,
    auth,
    calendar,
    chat,
    dashboard,
    db_monitoring,
    github,
    health_checks,
    interns,
    issues,
    notifications,
    projects,
    releases,
    report_library,
    reports,
    sprints,
    templates,
    tickets,
    tracker,
    users,
)


api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(dashboard.router)
api_router.include_router(users.router)
api_router.include_router(interns.router)
api_router.include_router(report_library.router)
api_router.include_router(projects.router)
api_router.include_router(sprints.router)
api_router.include_router(issues.router)
api_router.include_router(releases.router)
api_router.include_router(github.router)
api_router.include_router(templates.router)
api_router.include_router(reports.router)
api_router.include_router(health_checks.router)
api_router.include_router(db_monitoring.router)
api_router.include_router(tickets.router)
api_router.include_router(tickets.rca_router)
api_router.include_router(calendar.router)
api_router.include_router(approvals.router)
api_router.include_router(notifications.router)
api_router.include_router(chat.router)
api_router.include_router(tracker.router)
