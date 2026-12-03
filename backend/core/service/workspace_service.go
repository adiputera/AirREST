package service

import (
	"context"
	"strings"

	"github.com/adiputera/airrest-backend/core/domain"
	"github.com/adiputera/airrest-backend/core/repository/postgres"
	"github.com/google/uuid"
)

var ErrCannotDeleteDefaultWorkspace = postgres.ErrCannotDeleteDefaultWorkspace

type WorkspaceService struct {
	workspaceRepo *postgres.WorkspaceRepository
}

func NewWorkspaceService(workspaceRepo *postgres.WorkspaceRepository) *WorkspaceService {
	return &WorkspaceService{workspaceRepo: workspaceRepo}
}

func (s *WorkspaceService) Create(ctx context.Context, user *domain.User, name, description string) (*domain.Workspace, error) {
	name = strings.TrimSpace(name)
	if err := ValidateName(name); err != nil {
		return nil, err
	}

	var desc *string
	if trimmedDesc := strings.TrimSpace(description); trimmedDesc != "" {
		desc = &trimmedDesc
	}

	actorID := user.ID
	ws := &domain.Workspace{
		ID:             uuid.New(),
		OwnerID:        user.ID,
		Name:           name,
		Description:    desc,
		IsDefault:      false,
		LastModifiedBy: &actorID,
	}

	if err := s.workspaceRepo.Create(ctx, ws); err != nil {
		return nil, err
	}
	return ws, nil
}

func (s *WorkspaceService) List(ctx context.Context, user *domain.User) ([]*domain.Workspace, error) {
	workspaces, err := s.workspaceRepo.ListByOwner(ctx, user.ID)
	if err != nil {
		return nil, err
	}
	if workspaces == nil {
		workspaces = make([]*domain.Workspace, 0)
	}
	return workspaces, nil
}

func (s *WorkspaceService) Get(ctx context.Context, user *domain.User, id uuid.UUID) (*domain.Workspace, error) {
	ws, err := s.workspaceRepo.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}

	// Only owner (or workspace:bypass) can view private workspace
	if ws.OwnerID != user.ID && !user.HasCapability(domain.CapWorkspaceBypass) {
		return nil, ErrForbidden
	}
	return ws, nil
}

func (s *WorkspaceService) Update(ctx context.Context, user *domain.User, id uuid.UUID, name string, description *string) (*domain.Workspace, error) {
	ws, err := s.Get(ctx, user, id)
	if err != nil {
		return nil, err
	}

	name = strings.TrimSpace(name)
	if err := ValidateName(name); err != nil {
		return nil, err
	}
	ws.Name = name
	if description != nil {
		d := *description
		ws.Description = &d
	}
	actorID := user.ID
	ws.LastModifiedBy = &actorID

	if err := s.workspaceRepo.Update(ctx, ws); err != nil {
		return nil, err
	}
	return ws, nil
}

func (s *WorkspaceService) Delete(ctx context.Context, user *domain.User, id uuid.UUID) error {
	ws, err := s.Get(ctx, user, id)
	if err != nil {
		return err
	}
	if ws.IsDefault {
		return ErrCannotDeleteDefaultWorkspace
	}

	return s.workspaceRepo.Delete(ctx, id, user.ID)
}
