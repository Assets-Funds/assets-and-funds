"""Persistence of providers and their connections."""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from assets_and_funds.exceptions import ConnectionNotFoundError
from assets_and_funds.models import Connection, Provider


class ConnectionRepository:
    """Reads and writes connections. The caller owns the transaction."""

    def __init__(self, session: AsyncSession) -> None:
        """Bind the repository to a session."""
        self._session = session

    @property
    def session(self) -> AsyncSession:
        """The session the repository works in, for services that join several repositories."""
        return self._session

    async def add(
        self, provider_id: str, provider_name: str, channel: str, secret: bytes | None
    ) -> Connection:
        """Create a connection, and its provider the first time it is seen."""
        if await self._session.get(Provider, provider_id) is None:
            self._session.add(Provider(id=provider_id, name=provider_name))
            await self._session.flush()
        connection = Connection(provider_id=provider_id, channel=channel, secret=secret)
        self._session.add(connection)
        await self._session.flush()
        return connection

    async def list(self) -> list[Connection]:
        """Return every connection, oldest first."""
        result = await self._session.scalars(select(Connection).order_by(Connection.created_at))
        return list(result)

    async def owned_by(self, user_id: str | None) -> Sequence[Connection]:
        """Return the connections of one user (``None``: unclaimed), oldest first."""
        result = await self._session.scalars(
            select(Connection).where(Connection.user_id == user_id).order_by(Connection.created_at)
        )
        return result.all()

    async def get(self, connection_id: str) -> Connection:
        """Return one connection.

        Raises:
            ConnectionNotFoundError: If the id is unknown.
        """
        connection = await self._session.get(Connection, connection_id)
        if connection is None:
            raise ConnectionNotFoundError(f"connection not found: {connection_id}")
        return connection
