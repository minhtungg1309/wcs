package response

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"warehouse_wcs/internal/domain"
)

// Envelope is the canonical REST response wrapper for all WCS APIs.
type Envelope struct {
	Code    int    `json:"code" example:"200"`
	Message string `json:"message" example:"Success"`
	Data    any    `json:"data,omitempty"`
}

func OK(c *gin.Context, data any) {
	c.JSON(http.StatusOK, Envelope{
		Code:    http.StatusOK,
		Message: http.StatusText(http.StatusOK),
		Data:    data,
	})
}

func Created(c *gin.Context, data any) {
	c.JSON(http.StatusCreated, Envelope{
		Code:    http.StatusCreated,
		Message: http.StatusText(http.StatusCreated),
		Data:    data,
	})
}

func Error(c *gin.Context, status int, message string) {
	if status < 100 || status > 599 {
		status = http.StatusInternalServerError
	}
	if message == "" {
		message = http.StatusText(status)
	}
	c.JSON(status, Envelope{
		Code:    status,
		Message: message,
	})
}

// DomainError maps domain sentinel errors to standard HTTP status codes.
func DomainError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, domain.ErrNotFound):
		Error(c, http.StatusNotFound, err.Error())
	case errors.Is(err, domain.ErrConflict):
		Error(c, http.StatusConflict, err.Error())
	case errors.Is(err, domain.ErrInvalidInput):
		Error(c, http.StatusBadRequest, err.Error())
	default:
		Error(c, http.StatusInternalServerError, err.Error())
	}
}
