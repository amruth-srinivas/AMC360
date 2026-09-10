import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "framer-motion";
import { Building2, Briefcase, FolderKanban, Github, Hash, Mail, MapPin, Pencil, Phone, Plus, Trash2, User, X } from "lucide-react";
import { useEffect } from "react";
import { Controller, useFieldArray, useForm, type FieldErrors } from "react-hook-form";
import { toast } from "sonner";

import {
  buildProjectFormData,
  projectSchema,
  projectToFormValues,
  type ProjectFormRecord,
  type ProjectFormValues,
} from "../lib/project-form";
import { api } from "../lib/api";
import type { GitHubRepository } from "./github-types";
import { Button } from "./ui/button";
import { FormField, IconInput } from "./ui/form-field";
import { Select, Textarea } from "./ui/input";
import { UserAvatar } from "./ui/avatar";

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
    queryFn: () =>
      api.get<
        Array<{ id: number; name: string; role: string; email: string; designation: string | null; has_avatar?: boolean }>
      >("/users/directory"),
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

  const contacts = useFieldArray({
    control: form.control,
    name: "contact_persons",
  });

  const watchedMemberIds = form.watch("member_ids") ?? [];
  const watchedLeadIds = form.watch("team_lead_ids") ?? [];

  useEffect(() => {
    if (open) {
      form.reset(projectToFormValues(project));
    }
  }, [open, project, form]);

  const updateMutation = useMutation({
    mutationFn: (values: ProjectFormValues) =>
      api.putForm(`/projects/${project.id}`, buildProjectFormData(values)),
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

  function onInvalid(errors: FieldErrors<ProjectFormValues>) {
    const first = Object.values(errors).find(
      (value) => value && typeof value === "object" && "message" in value && value.message,
    );
    toast.error(
      first && typeof first === "object" && "message" in first
        ? String(first.message)
        : "Please complete the required fields.",
    );
  }

  if (!open) return null;

  const leadCandidates = (users.data ?? []).filter(
    (user) => user.role === "team_lead" || user.role === "admin",
  );
  const memberCandidates = (users.data ?? []).filter((user) => user.role === "team_member");

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close panel"
        className="absolute inset-0 bg-gray-900/40 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <motion.aside
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", stiffness: 320, damping: 34 }}
        className="relative flex h-full w-full max-w-none flex-col bg-white shadow-2xl sm:w-1/2"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between gap-4 border-b border-primary/10 bg-primary-light px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary shadow-sm">
              <Pencil className="h-4 w-4 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-gray-900">Edit project</h2>
              <p className="text-xs text-gray-600">Update overview, team, and contacts</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-white/70 hover:text-gray-800"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="flex min-h-0 flex-1 flex-col"
          noValidate
          onSubmit={form.handleSubmit(onSubmit, onInvalid)}
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            <div className="space-y-7">
              <section className="space-y-4">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  Overview
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Project no" error={form.formState.errors.project_no?.message} icon={Hash}>
                    <Controller
                      control={form.control}
                      name="project_no"
                      render={({ field }) => (
                        <IconInput className="font-mono !rounded-md !py-1.5 !pr-3 text-sm" {...field} />
                      )}
                    />
                  </FormField>
                  <FormField label="Status" error={form.formState.errors.status?.message}>
                    <Controller
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <Select className="min-h-11 !rounded-md !px-3 !py-1.5 text-sm" {...field}>
                          <option value="active">Active</option>
                          <option value="on_hold">On hold</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </Select>
                      )}
                    />
                  </FormField>
                  <FormField
                    className="sm:col-span-2"
                    label="Project name"
                    error={form.formState.errors.name?.message}
                    icon={FolderKanban}
                  >
                    <Controller
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <IconInput className="!rounded-md !py-1.5 !pr-3 text-sm" {...field} />
                      )}
                    />
                  </FormField>
                  <FormField
                    label="Client company"
                    error={form.formState.errors.client_name?.message}
                    icon={Building2}
                  >
                    <Controller
                      control={form.control}
                      name="client_name"
                      render={({ field }) => (
                        <IconInput className="!rounded-md !py-1.5 !pr-3 text-sm" {...field} />
                      )}
                    />
                  </FormField>
                  <FormField label="Customer name" error={form.formState.errors.customer_name?.message} icon={User}>
                    <Controller
                      control={form.control}
                      name="customer_name"
                      render={({ field }) => (
                        <IconInput className="!rounded-md !py-1.5 !pr-3 text-sm" {...field} />
                      )}
                    />
                  </FormField>
                </div>
                <FormField
                  className="sm:col-span-2"
                  label="GitHub"
                  error={form.formState.errors.github_url?.message}
                  icon={Github}
                >
                  <Controller
                    control={form.control}
                    name="github_url"
                    render={({ field }) => (
                      <IconInput
                        className="font-mono !rounded-md !py-1.5 !pr-3 text-sm"
                        placeholder="https://github.com/org/repo or org/repo"
                        {...field}
                      />
                    )}
                  />
                </FormField>
                {(githubRepos.data ?? []).length > 0 ? (
                  <FormField className="sm:col-span-2" label="Connected repository">
                    <Select
                      className="min-h-11 !rounded-md !px-3 !py-1.5 text-sm"
                      value={String(form.watch("github_repository_id") ?? "")}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (!value) {
                          form.setValue("github_repository_id", undefined);
                          return;
                        }
                        const repo = (githubRepos.data ?? []).find((item) => String(item.id) === value);
                        form.setValue("github_repository_id", Number(value));
                        if (repo?.html_url) form.setValue("github_url", repo.html_url);
                      }}
                    >
                      <option value="">Use the GitHub URL above</option>
                      {(githubRepos.data ?? []).map((repo) => (
                        <option key={repo.id} value={repo.id}>
                          {repo.full_name}
                        </option>
                      ))}
                    </Select>
                  </FormField>
                ) : null}
                {form.watch("status") === "active" ? (
                  <p className="text-xs leading-relaxed text-gray-500">
                    Active projects include project management — Epics, Stories, Sprints, and the Issues tab.
                  </p>
                ) : null}
                <div className="grid items-stretch gap-4 sm:grid-cols-2">
                  <FormField className="h-full" label="Details" error={form.formState.errors.details?.message}>
                    <Controller
                      control={form.control}
                      name="details"
                      render={({ field }) => (
                        <Textarea
                          rows={5}
                          className="h-full min-h-[8.5rem] resize-y !rounded-md text-sm"
                          {...field}
                        />
                      )}
                    />
                  </FormField>
                  <FormField
                    className="h-full"
                    label="Company address"
                    error={form.formState.errors.company_address?.message}
                    icon={MapPin}
                    iconAlign="top"
                  >
                    <Controller
                      control={form.control}
                      name="company_address"
                      render={({ field }) => (
                        <Textarea
                          rows={5}
                          className="h-full min-h-[8.5rem] resize-y !rounded-md text-sm"
                          {...field}
                        />
                      )}
                    />
                  </FormField>
                </div>
              </section>

              <section className="space-y-4">
                <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">Team</h3>
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  <div className="flex min-h-0 flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-gray-700">Team leads</p>
                      <span className="text-[11px] text-gray-400">
                        {watchedLeadIds.length ? `${watchedLeadIds.length} selected` : "Optional"}
                      </span>
                    </div>
                    <div className="max-h-40 min-h-[7.5rem] space-y-1 overflow-y-auto rounded-md border border-gray-200 bg-white p-1.5">
                      {leadCandidates.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-gray-400">No team leads available</p>
                      ) : (
                        leadCandidates.map((user) => {
                          const checked = watchedLeadIds.includes(user.id);
                          return (
                            <label
                              key={user.id}
                              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-gray-50"
                            >
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...watchedLeadIds, user.id]
                                    : watchedLeadIds.filter((id) => id !== user.id);
                                  form.setValue("team_lead_ids", next, { shouldDirty: true });
                                  form.setValue("team_lead_id", next[0], { shouldDirty: true });
                                }}
                              />
                              <UserAvatar name={user.name} userId={user.id} hasAvatar={user.has_avatar} size="sm" />
                              <span className="min-w-0 truncate text-sm text-gray-800">{user.name}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                  <div className="flex min-h-0 flex-col gap-1.5">
                    <p className="text-xs font-medium text-gray-700">Members</p>
                    <div className="max-h-40 min-h-[7.5rem] space-y-1 overflow-y-auto rounded-md border border-gray-200 bg-white p-1.5">
                      {memberCandidates.length === 0 ? (
                        <p className="px-2 py-3 text-xs text-gray-400">No members available</p>
                      ) : (
                        memberCandidates.map((user) => {
                          const checked = watchedMemberIds.includes(user.id);
                          return (
                            <label
                              key={user.id}
                              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-gray-50"
                            >
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...watchedMemberIds, user.id]
                                    : watchedMemberIds.filter((id) => id !== user.id);
                                  form.setValue("member_ids", next, { shouldDirty: true });
                                }}
                              />
                              <UserAvatar name={user.name} userId={user.id} hasAvatar={user.has_avatar} size="sm" />
                              <span className="min-w-0 truncate text-sm text-gray-800">{user.name}</span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              </section>

              <section className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-gray-400">
                    Contact persons
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => contacts.append({ name: "", designation: "", email: "", phone: "" })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </Button>
                </div>
                <div className="space-y-5">
                  {contacts.fields.map((field, index) => (
                    <div key={field.id} className="grid gap-4 sm:grid-cols-2">
                      <FormField label="Name" icon={User}>
                        <Controller
                          control={form.control}
                          name={`contact_persons.${index}.name`}
                          render={({ field: f }) => (
                            <IconInput className="!rounded-md !py-1.5 text-sm" placeholder="Name" {...f} />
                          )}
                        />
                      </FormField>
                      <FormField label="Role" icon={Briefcase}>
                        <Controller
                          control={form.control}
                          name={`contact_persons.${index}.designation`}
                          render={({ field: f }) => (
                            <IconInput
                              className="!rounded-md !py-1.5 text-sm"
                              placeholder="Designation"
                              {...f}
                            />
                          )}
                        />
                      </FormField>
                      <FormField label="Email" icon={Mail}>
                        <Controller
                          control={form.control}
                          name={`contact_persons.${index}.email`}
                          render={({ field: f }) => (
                            <IconInput
                              className="!rounded-md !py-1.5 text-sm"
                              type="email"
                              placeholder="Email"
                              {...f}
                            />
                          )}
                        />
                      </FormField>
                      <FormField label="Phone" icon={Phone}>
                        <Controller
                          control={form.control}
                          name={`contact_persons.${index}.phone`}
                          render={({ field: f }) => (
                            <IconInput className="!rounded-md !py-1.5 text-sm" placeholder="Phone" {...f} />
                          )}
                        />
                      </FormField>
                      {contacts.fields.length > 1 ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-700 sm:col-span-2"
                          onClick={() => contacts.remove(index)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove contact
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-3">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>
      </motion.aside>
    </div>
  );
}
