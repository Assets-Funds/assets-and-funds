"""Documentos screen."""

from fastapi import APIRouter, Depends, Response

from assets_and_funds.auth import current_user
from assets_and_funds.errors import PRIVATE_RESPONSES, ApiError
from assets_and_funds.queries import DocumentQuery
from assets_and_funds.schemas.xray import DocumentPage

router = APIRouter(
    tags=["documents"], responses=PRIVATE_RESPONSES, dependencies=[Depends(current_user)]
)


@router.get("/documents", operation_id="get_documents")
async def get_documents(filters: DocumentQuery) -> DocumentPage:
    """Third-party documents. The screen asks only for ``kind=morningstar-xray``."""
    return DocumentPage(items=[], page=filters.page, page_size=filters.page_size, total=0)


@router.get(
    "/documents/{document_id}/file",
    operation_id="get_document_file",
    response_class=Response,
    responses={200: {"content": {"*/*": {"schema": {"type": "string", "format": "binary"}}}}},
)
async def get_document_file(document_id: str) -> Response:
    """The original file, unmodified."""
    raise ApiError(404, "not-found", "Document not found")
