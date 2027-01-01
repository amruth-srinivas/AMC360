import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { Skeleton } from "primereact/skeleton";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { api } from "../lib/api";
import { formatDay } from "../lib/utils";
import { useAuth } from "../store/use-auth";
import { InternReportsPanel } from "./intern-reports";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { EmptyState, PageHeader, Section } from "./ui/card";
import { DateInput } from "./ui/controls";
import { FormDialog } from "./ui/dialog";
import { FormField } from "./ui/form-field";
import { Input, PasswordInput, Select } from "./ui/input";
import { toast } from "./ui/toast";

type InternRow = {
  id: number;
  name: string;
  email: string;
  employee_id: string | null;
  mentor_name: string | null;
  college_name: string | null;
  course: string | null;
  internship_start: string | null;
  internship_end: string | null;
  intern_profile_completed: boolean;
  project_names: string[];
  report_count: number;
  pending_reports: number;
};

type DirectoryUser = {
  id: number;
  name: string;
  role: string;
  is_active: boolean;
};

const internSchema = z.object({
  name: z.string().min(2, "Name is required"),
  employee_id: z.string().min(1, "Employee ID is required"),
  email: z.string().email("Enter a valid email"),
  phone: z.string().min(10, "Phone must be at least 10 digits"),
  birthday: z.string().optional().or(z.literal("")),
  mentor_id: z.string().min(1, "Choose a mentor"),
  project_ids: z.array(z.number()).min(1, "Assign at least one project"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const emptyIntern = {
  name: "",
  employee_id: "",
  email: "",
  phone: "",
  birthday: "",
  mentor_id: "",
  project_ids: [] as number[],
  password: "",
};

export function InternsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const interns = useQuery({
    queryKey: ["interns"],
    queryFn: () => api.get<InternRow[]>("/interns"),
  });
  const rows = interns.data ?? [];
  const selected = rows.find((item) => item.id === selectedId) ?? null;
  const canReview = user?.role === "admin" || Boolean(selected && user);
  const isAdmin = user?.role === "admin";
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => api.get<DirectoryUser[]>("/users"),
    enabled: isAdmin && formOpen,
  });
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.get<Array<{ id: number; name: string }>>("/projects"),
    enabled: isAdmin && formOpen,
  });
  const form = useForm<z.infer<typeof internSchema>>({
    resolver: zodResolver(internSchema),
    defaultValues: emptyIntern,
  });
  const selectedProjects = form.watch("project_ids") ?? [];
  const createMutation = useMutation({
    mutationFn: (values: z.infer<typeof internSchema>) =>
      api.post("/users", {
        ...values,
        role: "intern",
        designation: null,
        birthday: values.birthday || null,
        mentor_id: Number(values.mentor_id),
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["interns"] }),
        queryClient.invalidateQueries({ queryKey: ["users"] }),
      ]);
      toast.success("Intern created");
      closeForm();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function openForm() {
    form.reset(emptyIntern);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    form.reset(emptyIntern);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={isAdmin ? "Interns" : "Intern tracker"}
        description="Mentors, projects, internship dates, and the reports each intern has submitted."
        actions={
          isAdmin ? (
            <Button icon="pi pi-user-plus" onClick={openForm}>
              Create intern
            </Button>
          ) : null
        }
      />
      <Section title="Intern list" meta={rows.length} flush>
        {interns.isLoading ? (
          <div className="p-4">
            <Skeleton height="180px" />
          </div>
        ) : (
        <DataTable
          value={rows}
          dataKey="id"
          rowHover
          selectionMode="single"
          selection={selected}
          onSelectionChange={(event) => setSelectedId((event.value as InternRow | null)?.id ?? null)}
          emptyMessage={<EmptyState icon="pi pi-users" text="No interns are assigned yet." />}
          tableStyle={{ minWidth: 860 }}
        >
          <Column field="name" header="Intern" sortable />
          <Column field="mentor_name" header="Mentor" body={(item: InternRow) => item.mentor_name ?? "—"} />
          <Column
            header="Projects"
            body={(item: InternRow) => (item.project_names.length ? item.project_names.join(", ") : "—")}
          />
          <Column field="college_name" header="College" body={(item: InternRow) => item.college_name ?? "Pending"} />
          <Column
            header="Internship"
            body={(item: InternRow) =>
              item.internship_start && item.internship_end
                ? `${formatDay(item.internship_start)} – ${formatDay(item.internship_end)}`
                : "Pending"
            }
          />
          <Column
            header="Profile"
            body={(item: InternRow) => (
              <Badge variant={item.intern_profile_completed ? "success" : "warning"}>
                {item.intern_profile_completed ? "Complete" : "First login pending"}
              </Badge>
            )}
          />
          <Column
            header="Reports"
            body={(item: InternRow) =>
              item.pending_reports ? `${item.report_count} · ${item.pending_reports} pending` : String(item.report_count)
            }
          />
        </DataTable>
        )}
      </Section>
      {selected ? (
        <InternReportsPanel internId={selected.id} canReview={canReview} />
      ) : (
        <Section title="Reports">
          <EmptyState icon="pi pi-file" text="Select an intern to review their reports." />
        </Section>
      )}

      <FormDialog
        open={formOpen}
        title="Create intern"
        onHide={closeForm}
        footer={
          <>
            <Button variant="outline" onClick={closeForm}>
              Cancel
            </Button>
            <Button type="submit" form="intern-form" loading={createMutation.isPending}>
              Create intern
            </Button>
          </>
        }
      >
        <form
          id="intern-form"
          noValidate
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={form.handleSubmit(
            (values) => createMutation.mutate(values),
            (errors) => {
              const first = Object.values(errors)[0]?.message;
              toast.error(first ? String(first) : "Please fix the highlighted fields");
            },
          )}
        >
          <FormField label="Full name" required error={form.formState.errors.name?.message}>
            <Controller control={form.control} name="name" render={({ field }) => <Input placeholder="Full name" {...field} />} />
          </FormField>
          <FormField label="Employee ID" required error={form.formState.errors.employee_id?.message}>
            <Controller control={form.control} name="employee_id" render={({ field }) => <Input placeholder="INT-001" {...field} />} />
          </FormField>
          <FormField label="Email" required error={form.formState.errors.email?.message}>
            <Controller control={form.control} name="email" render={({ field }) => <Input type="email" placeholder="name@company.com" {...field} />} />
          </FormField>
          <FormField label="Phone" required error={form.formState.errors.phone?.message}>
            <Controller control={form.control} name="phone" render={({ field }) => <Input type="tel" placeholder="+91 98765 43210" {...field} />} />
          </FormField>
          <FormField label="Birthday" error={form.formState.errors.birthday?.message}>
            <Controller
              control={form.control}
              name="birthday"
              render={({ field }) => <DateInput value={field.value ?? ""} onChange={field.onChange} max={new Date().toISOString().slice(0, 10)} />}
            />
          </FormField>
          <FormField label="Mentor" required error={form.formState.errors.mentor_id?.message}>
            <Controller
              control={form.control}
              name="mentor_id"
              render={({ field }) => (
                <Select {...field}>
                  <option value="">Select mentor</option>
                  {(users.data ?? [])
                    .filter((item) => item.is_active && (item.role === "admin" || item.role === "team_lead" || item.role === "team_member"))
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </Select>
              )}
            />
          </FormField>
          <FormField label="Projects" required error={form.formState.errors.project_ids?.message} className="sm:col-span-2">
            <div className="grid max-h-40 gap-2 overflow-auto rounded border border-gray-200 p-3">
              {(projects.data ?? []).map((project) => {
                const checked = selectedProjects.includes(project.id);
                return (
                  <label key={project.id} className="flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? selectedProjects.filter((id) => id !== project.id)
                          : [...selectedProjects, project.id];
                        form.setValue("project_ids", next, { shouldValidate: true });
                      }}
                    />
                    {project.name}
                  </label>
                );
              })}
            </div>
          </FormField>
          <FormField
            label="Password"
            required
            hint="At least 8 characters."
            error={form.formState.errors.password?.message}
            className="sm:col-span-2"
          >
            <Controller
              control={form.control}
              name="password"
              render={({ field }) => <PasswordInput autoComplete="new-password" {...field} />}
            />
          </FormField>
        </form>
      </FormDialog>
    </div>
  );
}
