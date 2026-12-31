import { MultiSelect } from "primereact/multiselect";
import { Controller, useFieldArray, type FieldErrors, type UseFormReturn } from "react-hook-form";

import type { ProjectFormValues } from "../lib/project-form";
import { PROJECT_STATUS } from "../lib/project-status";
import { formatLabel } from "../lib/utils";
import { FormattedTextarea } from "./formatted-textarea";
import type { GitHubRepository } from "./github-types";
import { UserAvatar } from "./ui/avatar";
import { Button, IconButton } from "./ui/button";
import { useField } from "./ui/field-context";
import { FormField, FormSection } from "./ui/form-field";
import { Input, Select, Textarea } from "./ui/input";
import { toast } from "./ui/toast";

export type DirectoryUser = {
  id: number;
  name: string;
  role: string;
  email: string;
  designation: string | null;
  has_avatar?: boolean;
};

export function reportInvalid(errors: FieldErrors<ProjectFormValues>) {
  const firstMessage = (err: object): string | undefined => {
    for (const value of Object.values(err)) {
      if (!value || typeof value !== "object") continue;
      if ("message" in value && value.message) return String(value.message);
      const nested = firstMessage(value);
      if (nested) return nested;
    }
    return undefined;
  };
  toast.error(firstMessage(errors) ?? "Please complete the required fields before saving.");
}

function PeopleSelect({
  people,
  value,
  onChange,
  loading,
  lockedId,
  currentUserId,
  placeholder,
}: {
  people: DirectoryUser[];
  value: number[];
  onChange: (ids: number[]) => void;
  loading?: boolean;
  lockedId?: number;
  currentUserId?: number;
  placeholder: string;
}) {
  const field = useField();
  return (
    <MultiSelect
      inputId={field.id}
      className="w-full"
      options={people.map((person) => ({ ...person, locked: person.id === lockedId }))}
      optionLabel="name"
      optionValue="id"
      optionDisabled="locked"
      value={value}
      onChange={(event) => {
        const next = (event.value as number[]) ?? [];
        onChange(lockedId && !next.includes(lockedId) ? [lockedId, ...next] : next);
      }}
      display="chip"
      filter
      filterBy="name,email"
      filterPlaceholder="Search people"
      resetFilterOnHide
      showSelectAll={false}
      loading={loading}
      placeholder={loading ? "Loading people…" : placeholder}
      emptyMessage="No people available"
      itemTemplate={(person: DirectoryUser) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <UserAvatar name={person.name} userId={person.id} hasAvatar={person.has_avatar} />
          <span className="min-w-0">
            <span className="block truncate font-medium text-gray-900">
              {person.name}
              {person.id === currentUserId ? <span className="font-normal text-gray-500"> (you)</span> : null}
            </span>
            <span className="block truncate text-xs text-gray-500">{person.designation || formatLabel(person.role)}</span>
          </span>
        </span>
      )}
    />
  );
}

type TextName = "project_no" | "name" | "client_name" | "customer_name" | "github_url";

const CONTACT_FIELDS = [
  { key: "name", label: "Name", placeholder: "Full name", type: "text" },
  { key: "designation", label: "Designation", placeholder: "Job title", type: "text" },
  { key: "email", label: "Email", placeholder: "name@company.com", type: "email" },
  { key: "phone", label: "Phone", placeholder: "Phone number", type: "tel" },
] as const;

export function ProjectFormFields({
  form,
  leads,
  members,
  loadingPeople,
  lockedLeadId,
  currentUserId,
  repositories = [],
  statusHint,
}: {
  form: UseFormReturn<ProjectFormValues>;
  leads: DirectoryUser[];
  members: DirectoryUser[];
  loadingPeople?: boolean;
  lockedLeadId?: number;
  currentUserId?: number;
  repositories?: GitHubRepository[];
  statusHint?: string;
}) {
  const contacts = useFieldArray({ control: form.control, name: "contact_persons" });
  const errors = form.formState.errors;
  const leadIds = form.watch("team_lead_ids") ?? [];
  const memberIds = form.watch("member_ids") ?? [];
  const contactError = errors.contact_persons?.message || errors.contact_persons?.root?.message;

  const text = (name: TextName, label: string, placeholder: string, opts: { required?: boolean; wide?: boolean; mono?: boolean } = {}) => (
    <FormField label={label} required={opts.required ?? true} error={errors[name]?.message} className={opts.wide ? "sm:col-span-2" : undefined}>
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => <Input placeholder={placeholder} className={opts.mono ? "font-mono" : undefined} {...field} />}
      />
    </FormField>
  );

  return (
    <>
      <FormSection title="Project" description="Identification and current status.">
        {text("name", "Project name", "e.g. Core banking support", { wide: true })}
        {text("project_no", "Project number", "e.g. ISP2022503", { mono: true })}
        <FormField label="Status" required error={errors.status?.message} hint={statusHint}>
          <Controller
            control={form.control}
            name="status"
            render={({ field }) => (
              <Select {...field}>
                {Object.entries(PROJECT_STATUS).map(([value, meta]) => (
                  <option key={value} value={value}>
                    {meta.label}
                  </option>
                ))}
              </Select>
            )}
          />
        </FormField>
        <FormField label="Details" error={errors.details?.message} className="sm:col-span-2">
          <Controller
            control={form.control}
            name="details"
            render={({ field }) => (
              <FormattedTextarea rows={4} emoji={false} placeholder="Scope, service terms and background" value={field.value ?? ""} onChange={field.onChange} />
            )}
          />
        </FormField>
      </FormSection>

      <FormSection title="Client" description="The organisation this project serves.">
        {text("client_name", "Client company", "Company name")}
        {text("customer_name", "Customer name", "Primary customer contact")}
        <FormField label="Company address" required error={errors.company_address?.message} className="sm:col-span-2">
          <Controller
            control={form.control}
            name="company_address"
            render={({ field }) => <Textarea rows={2} placeholder="Street, city, postal code" {...field} />}
          />
        </FormField>
      </FormSection>

      <FormSection title="Team" description="People responsible for delivery.">
        <FormField label="Team leads" className="sm:col-span-2">
          <PeopleSelect
            people={leads}
            value={lockedLeadId && !leadIds.includes(lockedLeadId) ? [lockedLeadId, ...leadIds] : leadIds}
            lockedId={lockedLeadId}
            currentUserId={currentUserId}
            loading={loadingPeople}
            placeholder="Select team leads"
            onChange={(next) => {
              form.setValue("team_lead_ids", next, { shouldDirty: true });
              form.setValue("team_lead_id", next[0], { shouldDirty: true });
            }}
          />
        </FormField>
        <FormField label="Team members" className="sm:col-span-2">
          <PeopleSelect
            people={members}
            value={memberIds}
            loading={loadingPeople}
            placeholder="Select team members"
            onChange={(next) => form.setValue("member_ids", next, { shouldDirty: true })}
          />
        </FormField>
      </FormSection>

      <FormSection
        title="Point of contact"
        description="At least one point of contact is required."
        action={
          <Button size="sm" variant="outline" icon="pi pi-plus" onClick={() => contacts.append({ name: "", designation: "", email: "", phone: "" })}>
            Add point of contact
          </Button>
        }
      >
        {contactError ? <small className="p-error text-xs sm:col-span-2">{String(contactError)}</small> : null}
        {contacts.fields.map((item, index) => (
          <div key={item.id} className="rounded border border-gray-200 sm:col-span-2">
            <div className="flex h-9 items-center justify-between border-b border-gray-200 bg-[var(--ui-subtle)] pl-3 pr-1">
              <span className="ui-overline">Point of contact {index + 1}</span>
              {contacts.fields.length > 1 ? (
                <IconButton icon="pi pi-trash" label={`Remove point of contact ${index + 1}`} danger onClick={() => contacts.remove(index)} />
              ) : null}
            </div>
            <div className="grid gap-3 p-3 sm:grid-cols-2">
              {CONTACT_FIELDS.map((contact) => (
                <FormField key={contact.key} label={contact.label} error={errors.contact_persons?.[index]?.[contact.key]?.message}>
                  <Controller
                    control={form.control}
                    name={`contact_persons.${index}.${contact.key}`}
                    render={({ field }) => <Input type={contact.type} placeholder={contact.placeholder} {...field} />}
                  />
                </FormField>
              ))}
            </div>
          </div>
        ))}
      </FormSection>

      <FormSection title="Source control" description="Optional link to the project's repository.">
        {repositories.length > 0 ? (
          <FormField label="Connected repository" className="sm:col-span-2">
            <Select
              value={String(form.watch("github_repository_id") ?? "")}
              onChange={(event) => {
                const value = event.target.value;
                if (!value) {
                  form.setValue("github_repository_id", undefined);
                  return;
                }
                const repo = repositories.find((item) => String(item.id) === value);
                form.setValue("github_repository_id", Number(value));
                if (repo?.html_url) form.setValue("github_url", repo.html_url);
              }}
            >
              <option value="">Use the GitHub URL below</option>
              {repositories.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.full_name}
                </option>
              ))}
            </Select>
          </FormField>
        ) : null}
        {text("github_url", "GitHub repository", "https://github.com/org/repo or org/repo", { required: false, wide: true })}
      </FormSection>
    </>
  );
}
