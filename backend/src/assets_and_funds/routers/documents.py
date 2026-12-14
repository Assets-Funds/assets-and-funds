"""Documentos screen."""

from typing import cast

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select

from assets_and_funds.auth import CurrentUser, current_user
from assets_and_funds.errors import PRIVATE_RESPONSES, ApiError
from assets_and_funds.models import Connection, Document
from assets_and_funds.queries import DocumentQuery
from assets_and_funds.routers.summary import Session
from assets_and_funds.schemas.common import Channel, Source
from assets_and_funds.schemas.xray import Document as DocumentOut
from assets_and_funds.schemas.xray import DocumentKind, DocumentPage

router = APIRouter(
    tags=["documents"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/documents", operation_id="get_documents")
async def get_documents(
    filters: DocumentQuery, session: Session, user: CurrentUser
) -> DocumentPage:
    """Third-party documents, newest first. The screen asks only for ``kind=morningstar-xray``."""
    query = (
        select(Document, Connection, func.length(Document.content))
        .join(Connection, Document.connection_id == Connection.id)
        .where(Connection.user_id == user)
        .order_by(Document.created_at.desc())
    )
    if filters.kind:
        query = query.where(Document.kind == filters.kind)
    if filters.provider:
        query = query.where(Connection.provider_id == filters.provider)
    rows = (await session.execute(query)).all()
    start = (filters.page - 1) * filters.page_size
    items = [
        DocumentOut(
            id=d.id,
            provider_id=c.provider_id,
            kind=cast(DocumentKind, d.kind),
            period=d.period,
            created_at=d.created_at,
            size_bytes=size,
            media_type=d.media_type,
            source=Source(provider=c.provider_id, channel=cast(Channel, c.channel)),
        )
        for d, c, size in rows[start : start + filters.page_size]
    ]
    return DocumentPage(
        items=items, page=filters.page, page_size=filters.page_size, total=len(rows)
    )


@router.get(
    "/documents/{document_id}/file",
    operation_id="get_document_file",
    response_class=Response,
    responses={200: {"content": {"*/*": {"schema": {"type": "string", "format": "binary"}}}}},
)
async def get_document_file(document_id: str, session: Session, user: CurrentUser) -> Response:
    """The original file, unmodified."""
    row = (
        await session.execute(
            select(Document)
            .join(Connection, Document.connection_id == Connection.id)
            .where(Document.id == document_id, Connection.user_id == user)
        )
    ).scalar_one_or_none()
    if row is None:
        raise ApiError(404, "not-found", "Document not found")
    return Response(row.content, media_type=row.media_type)
