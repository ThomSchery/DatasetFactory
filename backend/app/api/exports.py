from collections.abc import Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse, Response
from pydantic import Field, model_validator

from backend.app.api.errors import ErrorEnvelope, StrictModel, error_envelope
from backend.app.managers.workflow.contracts import (
    ExportRecord,
)
from backend.app.managers.workflow.export_use_cases import (
    ExportSplitRatios,
    ExportUseCaseError,
    ExportUseCases,
)


class ExportSplitRequest(StrictModel):
    train: float = Field(default=0.8, ge=0, le=1)
    valid: float = Field(default=0.1, ge=0, le=1)
    test: float = Field(default=0.1, ge=0, le=1)

    @model_validator(mode="after")
    def require_complete_ratio(self) -> "ExportSplitRequest":
        if abs(self.train + self.valid + self.test - 1) > 1e-9:
            raise ValueError("split ratios must sum to 1")
        return self


class CreateExportRequest(StrictModel):
    run_id: str = Field(min_length=1)
    format: Literal["coco", "roboflow_coco"] = "coco"
    split: ExportSplitRequest = Field(default_factory=ExportSplitRequest)
    seed: int = 0


class ExportResponse(StrictModel):
    id: str
    run_id: str
    status: str
    input_revision: int
    error_code: str | None
    manifest: dict[str, Any] | None
    output_relpath: str | None


ExportProvider = Callable[[], ExportUseCases]


def _export_response(record: ExportRecord) -> ExportResponse:
    return ExportResponse(**vars(record))


def _export_error(request: Request, error: ExportUseCaseError) -> JSONResponse:
    if error.code in {"run_not_found", "export_not_found", "export_folder_missing"}:
        status_code = 404
    elif error.code in {"export_running", "export_not_completed"}:
        status_code = 409
    elif error.code in {"export_unavailable", "export_persistence_failed"}:
        status_code = 500
    elif error.code == "folder_opener_unavailable":
        status_code = 503
    else:
        status_code = 400
    envelope = error_envelope(
        request,
        code=error.code,
        message="The COCO export request could not be completed.",
        details=error.details,
    )
    return JSONResponse(status_code=status_code, content=envelope.model_dump())


def create_exports_router(export_provider: ExportProvider) -> APIRouter:
    router = APIRouter(prefix="/api/v1/exports", tags=["exports"])

    @router.post(
        "",
        response_model=ExportResponse,
        status_code=202,
        responses={
            400: {"model": ErrorEnvelope},
            404: {"model": ErrorEnvelope},
            409: {"model": ErrorEnvelope},
        },
    )
    def create_export(
        payload: CreateExportRequest,
        request: Request,
        exports: Annotated[ExportUseCases, Depends(export_provider)],
    ) -> ExportResponse | JSONResponse:
        # Authorization policy: local-public. Only a controlled run id enters.
        try:
            return _export_response(
                exports.create_export(
                    payload.run_id,
                    export_format=payload.format,
                    split_ratios=ExportSplitRatios(
                        train=payload.split.train,
                        valid=payload.split.valid,
                        test=payload.split.test,
                    ),
                    seed=payload.seed,
                )
            )
        except ExportUseCaseError as error:
            return _export_error(request, error)

    @router.get("", response_model=list[ExportResponse])
    def list_exports(
        run_id: Annotated[str, Query(min_length=1)],
        request: Request,
        exports: Annotated[ExportUseCases, Depends(export_provider)],
    ) -> list[ExportResponse] | JSONResponse:
        # Authorization policy: local-public. FE-048: one run's exports, newest first.
        try:
            return [_export_response(record) for record in exports.list_exports(run_id)]
        except ExportUseCaseError as error:
            return _export_error(request, error)

    @router.get("/latest", response_model=ExportResponse | None)
    def get_latest_export(
        run_id: Annotated[str, Query(min_length=1)],
        request: Request,
        exports: Annotated[ExportUseCases, Depends(export_provider)],
    ) -> ExportResponse | JSONResponse | None:
        try:
            record = exports.get_latest_export(run_id)
            return None if record is None else _export_response(record)
        except ExportUseCaseError as error:
            return _export_error(request, error)

    @router.get("/{export_id}", response_model=ExportResponse)
    def get_export(
        export_id: str,
        request: Request,
        exports: Annotated[ExportUseCases, Depends(export_provider)],
    ) -> ExportResponse | JSONResponse:
        try:
            return _export_response(exports.get_export(export_id))
        except ExportUseCaseError as error:
            return _export_error(request, error)

    @router.post(
        "/{export_id}/open-folder",
        status_code=204,
        responses={
            404: {"model": ErrorEnvelope},
            409: {"model": ErrorEnvelope},
            503: {"model": ErrorEnvelope},
        },
    )
    def open_export_folder(
        export_id: str,
        request: Request,
        exports: Annotated[ExportUseCases, Depends(export_provider)],
    ) -> Response:
        # Authorization policy: local-public. FE-047: the backend shows the
        # export's own workspace folder; no path enters from the client.
        try:
            exports.open_export_folder(export_id)
        except ExportUseCaseError as error:
            return _export_error(request, error)
        return Response(status_code=204)

    return router
