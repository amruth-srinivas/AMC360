import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";

import { api } from "../lib/api";
import { buildProjectFormData, projectSchema, projectToFormValues, type ProjectFormRecord, type ProjectFormValues } from "../lib/project-form";
import type { GitHubRepository } from "./github-types";
import { ProjectFormFields, reportInvalid, type DirectoryUser } from "./project-form";
import { Button } from "./ui/button";
import { Drawer } from "./ui/dialog";
import { toast } from "./ui/toast";

export function ProjectEditDrawer({
  project,
  open,
  onClose,
}: {
  project: ProjectFormRecord;
  open: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ["users-directory"],
    queryFn: () => api.get<DirectoryUser[]>("/users/directory"),
    enabled: open,
  });
  const githubRepos = useQuery({
    queryKey: ["github-repositories", "enabled"],
    queryFn: () => api.get<GitHubRepository[]>("/github/repositories?enabled=true"),
    enabled: open,
    retry: false,
  });

  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectSchema),
    defaultValues: projectToFormValues(project),
  });

  useEffect(() => {
    if (open) {
      form.reset(projectToFormValues(project));
    }
  }, [open, project, form]);

  const updateMutation = useMutation({
    mutationFn: (values: ProjectFormValues) => api.putForm(`/projects/${project.id}`, buildProjectFormData(values)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      toast.success("Project updated");
      onClose();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function onSubmit(values: ProjectFormValues) {
    updateMutation.mutate({
      ...values,
      contact_persons: values.contact_persons.filter((person) => person.name?.trim()),
    });
  }

  const people = users.data ?? [];
  const assigned = new Set(project.member_ids ?? []);

  return (
    <Drawer
      open={open}
      title="Edit project"
      description={`${project.project_no} · ${project.name}`}
      onHide={onClose}
      onSubmit={form.handleSubmit(onSubmit, reportInvalid)}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={updateMutation.isPending}>
            Save changes
          </Button>
        </>
      }
    >
      <ProjectFormFields
        form={form}
        leads={people.filter((user) => user.role === "team_lead" || user.role === "admin")}
        members={people.filter((user) => user.role === "team_member" || user.role === "intern" || assigned.has(user.id))}
        loadingPeople={users.isLoading}
        repositories={githubRepos.data}
        statusHint={form.watch("status") === "active" ? "Active projects include epics, stories, sprints and the Issues tab." : undefined}
      />
    </Drawer>
  );
}
