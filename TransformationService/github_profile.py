"""Validate the public fields extracted from GitHub GET /user."""
from datetime import datetime
from typing import TypedDict


class ProfileFields(TypedDict):
    public_repos: int
    followers: int
    following: int
    public_gists: int
    created_at: str


PROFILE_FIELDS = tuple(ProfileFields.__annotations__)


def parse_profile(data: object) -> ProfileFields:
    if not isinstance(data, dict) or data.keys() != ProfileFields.__required_keys__:
        raise ValueError("Unexpected GitHub profile fields")
    for field in PROFILE_FIELDS:
        if field == "created_at":
            continue
        count = data[field]
        if type(count) is not int or not 0 <= count <= 2**53 - 1:
            raise ValueError("Invalid GitHub count")
    created = data["created_at"]
    if not isinstance(created, str) or not created.endswith("Z"):
        raise ValueError("Invalid GitHub account creation time")
    datetime.fromisoformat(created)
    return ProfileFields(**data)
