import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "framer-motion";
import { Building2, FolderKanban, Hash, MapPin, Pencil, Plus, User, X } from "lucide-react";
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
        Array<{ id: number; name: string; role: string; email: string; designation: string | null }>
      >("/users/directory"),
    enabled: open,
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
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Project No" error={form.formState.errors.project_no?.message} icon={Hash}>
                  <Controller
                    control={form.control}
                    name="project_no"
                    render={({ field }) => (
                      <IconInput className="!rounded-md !py-1.5 !pr-3 text-sm" {...field} />
                    )}
                  />
                </FormField>
                <FormField label="Project name" error={form.formState.errors.name?.message} icon={FolderKanban}>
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

              <div className="grid gap-3 lg:grid-cols-[1fr_1fr_140px]">
                <FormField label="Details" error={form.formState.errors.details?.message}>
                  <Controller
                    control={form.control}
                    name="details"
                    render={({ field }) => (
                      <Textarea rows={3} className="!min-h-[84px] !rounded-md text-sm" {...field} />
                    )}
                  />
                </FormField>
                <FormField
                  label="Company address"
                  error={form.formState.errors.company_address?.message}
                  icon={MapPin}
                >
                  <Controller
                    control={form.control}
                    name="company_address"
                    render={({ field }) => (
                      <Textarea rows={3} className="!min-h-[84px] !rounded-md text-sm" {...field} />
                    )}
                  />
                </FormField>
                <FormField label="Status" error={form.formState.errors.status?.message}>
                  <Controller
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <Select className="!rounded-md !px-3 !py-1.5 text-sm" {...field}>
                        <option value="active">Active</option>
                        <option value="on_hold">On hold</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </Select>
                    )}
                  />
                </FormField>
              </div>

              {form.watch("status") === "active" ? (
                <p className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-800">
                  Active projects include project management — Epics, Stories, Sprints, and the Issues tab.
                </p>
              ) : null}

              <div className="rounded-md border border-gray-200 bg-gray-50/60 p-3">
                <p className="mb-2 text-sm font-semibold text-gray-900">Team</p>
                <div className="grid gap-3 lg:grid-cols-2">
                  <FormField label="Team lead">
                    <Controller
                      control={form.control}
                      name="team_lead_id"
                      render={({ field }) => (
                        <Select
                          className="!rounded-md !px-3 !py-1.5 text-sm"
                          value={field.value ?? ""}
                          onChange={(e) =>
                            field.onChange(e.target.value ? Number(e.target.value) : undefined)
                          }
                        >
                          <option value="">Unassigned</option>
                          {leadCandidates.map((user) => (
                            <option key={user.id} value={user.id}>
                              {user.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    />
                  </FormField>
                  <div>
                    <p className="mb-1 text-xs font-medium text-gray-700">Members</p>
                    <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-gray-200 bg-white p-2">
                      {memberCandidates.map((user) => {
                        const checked = watchedMemberIds.includes(user.id);
                        return (
                          <label
                            key={user.id}
                            className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-gray-50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...watchedMemberIds, user.id]
                                  : watchedMemberIds.filter((id) => id !== user.id);
                                form.setValue("member_ids", next, { shouldDirty: true });
                              }}
                            />
                            <UserAvatar name={user.name} size="sm" />
                            <span className="truncate text-sm">{user.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-md border border-gray-200 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-sm font-semibold text-gray-900">Contact persons</p>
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
                <div className="space-y-2">
                  {contacts.fields.map((field, index) => (
                    <div key={field.id} className="grid gap-2 sm:grid-cols-2">
                      <Controller
                        control={form.control}
                        name={`contact_persons.${index}.name`}
                        render={({ field: f }) => (
                          <IconInput className="!rounded-md !py-1.5 text-sm" placeholder="Name" {...f} />
                        )}
                      />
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
                      <Controller
                        control={form.control}
                        name={`contact_persons.${index}.email`}
                        render={({ field: f }) => (
                          <IconInput className="!rounded-md !py-1.5 text-sm" placeholder="Email" {...f} />
                        )}
                      />
                      <Controller
                        control={form.control}
                        name={`contact_persons.${index}.phone`}
                        render={({ field: f }) => (
                          <IconInput className="!rounded-md !py-1.5 text-sm" placeholder="Phone" {...f} />
                        )}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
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
