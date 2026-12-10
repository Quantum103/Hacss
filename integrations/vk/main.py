"""CampusFlow catalog using the transport from AU1GU7ST/afisha.fec at 7aa8310."""
import json
import os
from datetime import datetime
from uuid import UUID
from zoneinfo import ZoneInfo

import requests

from vk import VK


class CampusCatalog:
    def __init__(self, base_url, public_url, timezone):
        self.api = base_url.rstrip("/") + "/api/v1/events"
        self.public_url = public_url.rstrip("/")
        self.timezone = ZoneInfo(timezone)

    def list(self, page, scope):
        response = requests.get(self.api, params={"page": page, "pageSize": 5, "scope": scope}, timeout=8)
        response.raise_for_status()
        return response.json()

    def get(self, event_id):
        response = requests.get(f"{self.api}/{event_id}", timeout=8)
        if response.status_code == 404:
            return None
        response.raise_for_status()
        return response.json()["data"]

    def details(self, event):
        starts = datetime.fromisoformat(event["startsAt"]).astimezone(self.timezone)
        return f'{event["title"]}\n{starts:%d.%m.%Y %H:%M} · {event["location"]}'


def button(label, action, **data):
    return label[:40], {"action": action, **data}, "secondary"


class CatalogBot:
    def __init__(self, vk, catalog):
        self.vk = vk
        self.catalog = catalog

    def handle(self, message):
        peer = message["peer_id"]
        menu = [button("Ближайшие", "list"), button("Прошедшие", "list", scope="past")]
        try:
            payload = json.loads(message.get("payload") or "{}")
        except (TypeError, ValueError):
            payload = {}
        if not isinstance(payload, dict):
            payload = {}
        try:
            if payload.get("action") == "event":
                try:
                    event_id = str(UUID(str(payload.get("id"))))
                except ValueError:
                    self.vk.send(peer, "Мероприятие не найдено.", [menu])
                    return
                event = self.catalog.get(event_id)
                if event is None:
                    self.vk.send(peer, "Мероприятие больше не доступно.", [menu])
                    return
                text = self.catalog.details(event) + "\n\n" + event["description"][:2400]
                if self.catalog.public_url:
                    text += f'\n\n{self.catalog.public_url}/events/{event_id}'
                self.vk.send(peer, text, [menu])
                return

            page = payload.get("page", 1)
            page = page if type(page) is int and 1 <= page <= 10000 else 1
            scope = "past" if payload.get("scope") == "past" else "upcoming"
            result = self.catalog.list(page, scope)
            events = result["data"]
            lines = [self.catalog.details(event) for event in events]
            keys = [[button(event["title"], "event", id=event["id"])] for event in events]
            pagination = []
            if page > 1:
                pagination.append(button("Назад", "list", page=page - 1, scope=scope))
            if page < result["pagination"]["totalPages"]:
                pagination.append(button("Далее", "list", page=page + 1, scope=scope))
            if pagination:
                keys.append(pagination)
            self.vk.send(peer, "\n\n".join(lines) or "В этом разделе пока нет мероприятий.", [*keys, menu])
        except requests.RequestException:
            self.vk.send(peer, "Афиша временно недоступна. Попробуйте ещё раз позже.", [menu])


def main():
    token = os.environ.get("VK_TOKEN", "")
    group_id = int(os.environ.get("VK_GROUP_ID", "0") or "0")
    if not token or group_id <= 0:
        raise SystemExit("Укажите VK_TOKEN и VK_GROUP_ID.")
    vk = VK(token, group_id, os.environ.get("VK_API_VERSION", "5.199"))
    catalog = CampusCatalog(
        os.environ.get("CAMPUS_API_URL", "http://127.0.0.1:8080"),
        os.environ.get("CAMPUS_PUBLIC_URL", ""),
        os.environ.get("COLLEGE_TIMEZONE", "Europe/Moscow"),
    )
    vk.poll(CatalogBot(vk, catalog).handle)


if __name__ == "__main__":
    main()
