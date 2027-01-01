import { useState } from "react";

import { api } from "../lib/api";
import { useAuth } from "../store/use-auth";
import type { CurrentUser } from "../store/auth-types";
import { Button } from "./ui/button";
import { DateInput } from "./ui/controls";
import { FormDialog } from "./ui/dialog";
import { Input } from "./ui/input";
import { FormField } from "./ui/form-field";
import { toast } from "./ui/toast";

function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function InternOnboarding() {
  const { user, setUser } = useAuth();
  const [college, setCollege] = useState("");
  const [course, setCourse] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [birthday, setBirthday] = useState(user?.birthday ?? "");
  const [saving, setSaving] = useState(false);

  const open = Boolean(user?.role === "intern" && !user.intern_profile_completed);

  const save = async () => {
    if (college.trim().length < 2) {
      toast.error("Enter your college name");
      return;
    }
    if (course.trim().length < 2) {
      toast.error("Enter your course");
      return;
    }
    if (!start || !end) {
      toast.error("Choose the internship start and end dates");
      return;
    }
    if (end < start) {
      toast.error("End date must be on or after the start date");
      return;
    }
    if (!birthday && !user?.birthday) {
      toast.error("Choose your birthday");
      return;
    }
    setSaving(true);
    try {
      const updated = await api.put<CurrentUser>("/interns/me/profile", {
        college_name: college.trim(),
        course: course.trim(),
        internship_start: start,
        internship_end: end,
        birthday: birthday || user?.birthday || null,
      });
      setUser(updated);
      toast.success("Internship profile saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save internship profile");
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog
      open={open}
      title="Complete your internship profile"
      onHide={() => undefined}
      closable={false}
      footer={
        <Button type="button" loading={saving} onClick={() => void save()}>
          Save and continue
        </Button>
      }
    >
      <p className="mb-4 text-[13px] text-gray-600">
        Add your college and internship dates before you start using Chronos.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="College name" required className="sm:col-span-2">
          <Input value={college} onChange={setCollege} placeholder="College or university" />
        </FormField>
        <FormField label="Course" required className="sm:col-span-2">
          <Input value={course} onChange={setCourse} placeholder="Degree or programme" />
        </FormField>
        <FormField label="Internship start" required>
          <DateInput value={start} onChange={setStart} />
        </FormField>
        <FormField label="Internship end" required>
          <DateInput value={end} onChange={setEnd} />
        </FormField>
        {!user?.birthday ? (
          <FormField label="Birthday" required className="sm:col-span-2">
            <DateInput value={birthday} onChange={setBirthday} max={todayIso()} />
          </FormField>
        ) : null}
      </div>
    </FormDialog>
  );
}
