from collections.abc import Callable
from typing import Annotated, Literal, Self

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import Field, model_validator

from backend.app.api.annotations import (
    AnnotationResponse,
    BBoxRequest,
    annotation_response,
    review_error,
)
from backend.app.api.errors import ErrorEnvelope, StrictModel
from backend.app.managers.workflow.contracts import (
    StoredFrameReview,
)
from backend.app.managers.workflow.review_use_cases import ReviewUseCaseError, ReviewUseCases


class FrameReviewRequest(StrictModel):
    decision: Literal["accept", "reject", "reopen"]
    expected_version: int = Field(ge=1)


class CreateAnnotationRequest(StrictModel):
    category_id: str = Field(min_length=1)
    bbox: BBoxRequest
    expected_version: int = Field(ge=1)


class CopyPreviousAnnotationsRequest(StrictModel):
    """
    `categories` was added for FE-008, where the picker can select a subset of
    classes rather than one class or a whole kind. It is a separate scope rather
    than a list on `category`, so the three original shapes keep their exact
    meaning, and it is one request rather than one per class, so the copy stays
    the atomic operation FE-004 promised.
    """

    scope: Literal["game", "character", "category", "categories"]
    category_id: str | None = None
    category_ids: tuple[str, ...] | None = None
    expected_version: int = Field(ge=1)

    @model_validator(mode="after")
    def validate_category_scope(self) -> Self:
        if self.scope == "category" and not self.category_id:
            raise ValueError("category_id is required for category scope")
        if self.scope != "category" and self.category_id is not None:
            raise ValueError("category_id is only allowed for category scope")
        if self.scope == "categories" and not self.category_ids:
            raise ValueError("category_ids is required for categories scope")
        if self.scope != "categories" and self.category_ids is not None:
            raise ValueError("category_ids is only allowed for categories scope")
        if self.category_ids is not None and any(not item for item in self.category_ids):
            raise ValueError("category_ids must not contain an empty identifier")
        return self


class CopyPreviousAnnotationsResponse(StrictModel):
    copied: int
    replaced: int
    frame_version: int


class CopyPreviousToPendingResponse(StrictModel):
    frames: int
    copied: int
    replaced: int
    skipped: int
    frame_version: int


class PreviousFrameClassResponse(StrictModel):
    category_id: str
    count: int


class PreviousFrameClassesResponse(StrictModel):
    """
    What `copy-previous` would find, so the picker can offer only those classes.

    `previous_frame_id: null` is "this frame has no predecessor in its run";
    a non-null id with an empty `classes` is "the predecessor carries no
    annotations". Two different answers, because the panel has to say two
    different things, and neither is an error — this is a read.
    """

    previous_frame_id: str | None
    previous_frame_index: int | None
    classes: tuple[PreviousFrameClassResponse, ...]


class FrameDetailResponse(StrictModel):
    id: str
    run_id: str
    frame_index: int
    timestamp_ms: int
    stage_status: str
    review_status: str
    width: int
    height: int
    version: int
    review_revision: int
    annotations: tuple[AnnotationResponse, ...]


ReviewProvider = Callable[[], ReviewUseCases]


def _frame_response(record: StoredFrameReview) -> FrameDetailResponse:
    return FrameDetailResponse(
        id=record.id,
        run_id=record.run_id,
        frame_index=record.frame_index,
        timestamp_ms=record.timestamp_ms,
        stage_status=record.stage_status,
        review_status=record.review_status,
        width=record.width,
        height=record.height,
        version=record.version,
        review_revision=record.review_revision,
        annotations=tuple(annotation_response(item) for item in record.annotations),
    )


def create_frames_router(review_provider: ReviewProvider) -> APIRouter:
    router = APIRouter(prefix="/api/v1/frames", tags=["frames"])

    @router.get("/{frame_id}", response_model=FrameDetailResponse)
    def get_frame(
        frame_id: str,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> FrameDetailResponse | JSONResponse:
        try:
            return _frame_response(review.get_frame(frame_id))
        except ReviewUseCaseError as error:
            return review_error(request, error)

    @router.get(
        "/{frame_id}/image",
        response_class=FileResponse,
        response_model=None,
        responses={404: {"model": ErrorEnvelope}},
    )
    def get_frame_image(
        frame_id: str,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> FileResponse | JSONResponse:
        try:
            image = review.get_frame_image(frame_id)
        except ReviewUseCaseError as error:
            return review_error(request, error)
        return FileResponse(image.path, media_type=image.content_type)

    @router.post(
        "/{frame_id}/annotations",
        response_model=AnnotationResponse,
        status_code=201,
    )
    def create_annotation(
        frame_id: str,
        payload: CreateAnnotationRequest,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> AnnotationResponse | JSONResponse:
        try:
            record = review.create_manual_annotation(
                frame_id,
                category_id=payload.category_id,
                bbox=(
                    payload.bbox.x,
                    payload.bbox.y,
                    payload.bbox.width,
                    payload.bbox.height,
                ),
                expected_version=payload.expected_version,
            )
        except ReviewUseCaseError as error:
            return review_error(request, error)
        return annotation_response(record)

    @router.get(
        "/{frame_id}/annotations/previous-classes",
        response_model=PreviousFrameClassesResponse,
    )
    def previous_frame_classes(
        frame_id: str,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> PreviousFrameClassesResponse | JSONResponse:
        try:
            record = review.previous_frame_classes(frame_id)
        except ReviewUseCaseError as error:
            return review_error(request, error)
        return PreviousFrameClassesResponse(
            previous_frame_id=record.frame_id,
            previous_frame_index=record.frame_index,
            classes=tuple(
                PreviousFrameClassResponse(category_id=item.category_id, count=item.count)
                for item in record.classes
            ),
        )

    @router.post(
        "/{frame_id}/annotations/copy-previous",
        response_model=CopyPreviousAnnotationsResponse,
    )
    def copy_previous_annotations(
        frame_id: str,
        payload: CopyPreviousAnnotationsRequest,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> CopyPreviousAnnotationsResponse | JSONResponse:
        try:
            result = review.copy_previous_annotations(
                frame_id,
                scope=payload.scope,
                category_id=payload.category_id,
                category_ids=payload.category_ids,
                expected_version=payload.expected_version,
            )
        except ReviewUseCaseError as error:
            return review_error(request, error)
        return CopyPreviousAnnotationsResponse(**vars(result))

    @router.post(
        "/{frame_id}/annotations/copy-previous-to-pending",
        response_model=CopyPreviousToPendingResponse,
    )
    def copy_previous_to_pending(
        frame_id: str,
        payload: CopyPreviousAnnotationsRequest,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> CopyPreviousToPendingResponse | JSONResponse:
        """The same copy as `copy-previous`, applied to every pending frame of the run."""
        try:
            result = review.copy_previous_to_pending(
                frame_id,
                scope=payload.scope,
                category_id=payload.category_id,
                category_ids=payload.category_ids,
                expected_version=payload.expected_version,
            )
        except ReviewUseCaseError as error:
            return review_error(request, error)
        return CopyPreviousToPendingResponse(**vars(result))

    @router.post("/{frame_id}/review", response_model=FrameDetailResponse)
    def review_frame(
        frame_id: str,
        payload: FrameReviewRequest,
        request: Request,
        review: Annotated[ReviewUseCases, Depends(review_provider)],
    ) -> FrameDetailResponse | JSONResponse:
        try:
            record = review.review_frame(
                frame_id,
                decision=payload.decision,
                expected_version=payload.expected_version,
            )
        except ReviewUseCaseError as error:
            return review_error(request, error)
        return _frame_response(record)

    return router
