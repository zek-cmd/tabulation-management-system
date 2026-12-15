"use client";

import { useEffect, useRef, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogClose } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";
import { toast, Toaster } from "sonner";
import { getApiUrl } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Gauge, Trophy, Edit, Trash2, Plus, Users, Key, Download, Upload } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ScrollKeeper } from "@/components/ScrollKeeper";
import { AdminChatFab } from "@/components/ChatPanel";
import { GenderOrderSelect } from "@/components/GenderOrderSelect";
import { RepresentingOrderSelect } from "@/components/RepresentingOrderSelect";
import CriteriaScopeSelect from "@/components/CriteriaScopeSelect";
import { parseCriteriaScope } from "@/lib/criteriaScope";
import { parseGenderList } from "@/lib/gender";
import { parseRepresentingOrder, representingLabelsFor } from "@/lib/representing";
import { logoDisplaySrc } from "@/lib/logoUrl";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { PhaseEditor } from "@/components/PhaseEditor";
import { DEFAULT_PHASES, type EventPhase, storedPhases } from "@/lib/phases";

type EventSummary = {
  id: number;
  name: string;
  date: string;
  status: string;
  institutionName?: string;
  institutionAddress?: string;
  venue?: string;
  logoUrl?: string | null;
};

type User = {
  id: number;
  username: string;
  name: string;
  createdAt: string;
  createdBy: number | null;
  creator: {
    name: string;
    username: string;
  } | null;
};

export default function AdminDashboard() {
  const [dashboardTab, setDashboardTab] = useState("events");
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editEvent, setEditEvent] = useState<EventSummary | null>(null);
  const [editEventName, setEditEventName] = useState("");
  const [editEventDate, setEditEventDate] = useState("");
  const [editInstitutionName, setEditInstitutionName] = useState("");
  const [editInstitutionAddress, setEditInstitutionAddress] = useState("");
  const [editVenue, setEditVenue] = useState("");
  const [editLogoUrl, setEditLogoUrl] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);
  const [editHasTwoPhases, setEditHasTwoPhases] = useState(false);
  // The phases this contest is run in, in the order the admin set them
  const [editPhases, setEditPhases] = useState<EventPhase[]>(DEFAULT_PHASES);
  // Phases that already hold scores: these cannot be deleted
  const [editLockedPhases, setEditLockedPhases] = useState<string[]>([]);
  const [editSeparateGenders, setEditSeparateGenders] = useState(false);
  // One criteria at a time on the judges' live sheet
  const [editSubmitByCriteria, setEditSubmitByCriteria] = useState(false);
  // Which criteria the judge's sheet shows in that mode. Empty means every one.
  const [editSubmitCriteriaIds, setEditSubmitCriteriaIds] = useState<number[]>([]);
  // Gender labels for this event in display order, as "Mix,Male,Female".
  // The admin can add their own labels in the editor below.
  const [editGenderOrder, setEditGenderOrder] = useState("Male,Female,Mix");
  // The representing groups the contestants of this event actually use, in the
  // order the admin arranged them.
  const [editRepresentingLabels, setEditRepresentingLabels] = useState<string[]>([]);
  const [editRepresentingOrder, setEditRepresentingOrder] = useState<string[]>([]);
  const [editEventType, setEditEventType] = useState("PAGEANT");
  const [editFinalistsCount, setEditFinalistsCount] = useState("");
  const [editTieBreakingStrategy, setEditTieBreakingStrategy] = useState("INCLUDE_TIES");
  const [editFormError, setEditFormError] = useState("");

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<EventSummary | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [deleteError, setDeleteError] = useState("");

  // User management state
  const [users, setUsers] = useState<User[]>([]);
  const [createUserDialogOpen, setCreateUserDialogOpen] = useState(false);
  const [changePasswordDialogOpen, setChangePasswordDialogOpen] = useState(false);
  const [editUserDialogOpen, setEditUserDialogOpen] = useState(false);
  const [resetPasswordDialogOpen, setResetPasswordDialogOpen] = useState(false);
  const [deleteUserDialogOpen, setDeleteUserDialogOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [createUserError, setCreateUserError] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editName, setEditName] = useState("");
  const [editUserError, setEditUserError] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordError, setResetPasswordError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPasswordChange, setNewPasswordChange] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changePasswordError, setChangePasswordError] = useState("");
  const openEditDialog = async (event: EventSummary) => {
    setEditEvent(event);
    setEditEventName(event.name);
    setEditEventDate(event.date.slice(0, 10));
    setEditInstitutionName(event.institutionName || "");
    setEditInstitutionAddress(event.institutionAddress || "");
    setEditVenue(event.venue || "");
    setEditLogoUrl(event.logoUrl || null);
    
    // Fetch full event data to get the new fields
    try {
      const res = await fetch(getApiUrl(`/api/admin/events/${event.id}`));
      if (res.ok) {
        const fullEvent = await res.json();
        setEditHasTwoPhases(fullEvent.hasTwoPhases !== undefined ? fullEvent.hasTwoPhases : false);
        setEditPhases(storedPhases(fullEvent));
        setEditLockedPhases([]);
        // A phase that already carries scores must stay, so the scores are not orphaned
        fetch(getApiUrl(`/api/admin/events/${event.id}/phase-usage`))
          .then(r => (r.ok ? r.json() : { phases: [] }))
          .then((usage: { phases?: string[] }) => setEditLockedPhases(usage.phases || []))
          .catch(() => setEditLockedPhases([]));
        setEditEventType(fullEvent.eventType || "PAGEANT");
        setEditSeparateGenders(fullEvent.separateGenders || false);
        setEditGenderOrder(fullEvent.genderOrder || "Male,Female,Mix");
        setEditRepresentingOrder(parseRepresentingOrder(fullEvent.representingOrder));
        // The groups available to arrange are the ones the contestants use.
        fetch(getApiUrl(`/api/admin/contestants?eventId=${event.id}`))
          .then(r => (r.ok ? r.json() : []))
          .then((list: { grade?: string | null }[]) =>
            setEditRepresentingLabels(representingLabelsFor(list || [], fullEvent.representingOrder))
          )
          .catch(() => setEditRepresentingLabels([]));
        setEditLogoUrl(fullEvent.logoUrl || null);
        setEditFinalistsCount(fullEvent.finalistsCount ? fullEvent.finalistsCount.toString() : "");
        setEditTieBreakingStrategy(fullEvent.tieBreakingStrategy || "INCLUDE_TIES");
        setEditSubmitByCriteria(fullEvent.submitByCriteria === true);
        setEditSubmitCriteriaIds(parseCriteriaScope(fullEvent.submitCriteriaIds));
      }
    } catch (error) {
      console.error("Failed to fetch event details:", error);
      setEditHasTwoPhases(false);
      setEditPhases(DEFAULT_PHASES);
      setEditEventType("PAGEANT");
      setEditSeparateGenders(false);
      setEditGenderOrder("Male,Female,Mix");
      setEditRepresentingLabels([]);
      setEditRepresentingOrder([]);
      setEditFinalistsCount("");
      setEditTieBreakingStrategy("INCLUDE_TIES");
      setEditSubmitByCriteria(false);
      setEditSubmitCriteriaIds([]);
    }

    setEditFormError("");
    setEditDialogOpen(true);
  };

  const handleLogoUpload = async (eventId: number, file: File) => {
    setLogoUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("eventId", String(eventId));
      const res = await fetch(getApiUrl("/api/admin/logo"), { method: "POST", body });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to upload logo");
        return;
      }
      setEditLogoUrl(data.logoUrl);
      toast.success("Logo updated");
      setRefreshEvents(k => k + 1);
    } catch {
      toast.error("Failed to upload logo");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoRemove = async (eventId: number) => {
    setLogoUploading(true);
    try {
      const res = await fetch(getApiUrl(`/api/admin/logo?eventId=${eventId}`), { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to remove logo");
        return;
      }
      setEditLogoUrl(null);
      toast.success("Logo removed");
      setRefreshEvents(k => k + 1);
    } catch {
      toast.error("Failed to remove logo");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleEditEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editEvent) return;
    setEditFormError("");
    const res = await fetch(getApiUrl(`/api/admin/events/${editEvent.id}`), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        name: editEventName, 
        date: editEventDate, 
        institutionName: editInstitutionName, 
        institutionAddress: editInstitutionAddress, 
        venue: editVenue,
        hasTwoPhases: editHasTwoPhases,
        phases: editPhases,
        eventType: editEventType,
        // Gender splitting only makes sense for a pageant
        separateGenders: editEventType === "PAGEANT" ? editSeparateGenders : false,
        genderOrder: editGenderOrder,
        genders: parseGenderList(editGenderOrder),
        representingOrder: editRepresentingOrder,
        finalistsCount: editFinalistsCount ? parseInt(editFinalistsCount) : undefined,
        tieBreakingStrategy: editTieBreakingStrategy,
        submitByCriteria: editSubmitByCriteria,
        submitCriteriaIds: editSubmitCriteriaIds
      }),
    });
    if (res.ok) {
      setEditDialogOpen(false);
      setEditEvent(null);
      setEditTieBreakingStrategy("INCLUDE_TIES");
      toast.success('Event updated successfully');
      setRefreshEvents(k => k + 1);
    } else {
      setEditFormError("Failed to update event");
      toast.error('Failed to update event');
    }
  };

  const handleDeleteClick = (event: EventSummary) => {
    setEventToDelete(event);
    setDeleteDialogOpen(true);
    setDeleteConfirmInput("");
    setDeleteError("");
  };

  const handleConfirmDelete = async () => {
    if (!eventToDelete) return;
    if (deleteConfirmInput !== eventToDelete.name) {
      setDeleteError("Event name does not match. Please type the event name exactly to confirm deletion.");
      return;
    }
    const res = await fetch(getApiUrl(`/api/admin/events/${eventToDelete.id}`), {
      method: "DELETE",
    });
    if (res.ok) {
      setEvents(events => events.filter(e => e.id !== eventToDelete.id));
      setDeleteDialogOpen(false);
      setEventToDelete(null);
      setDeleteConfirmInput("");
      setDeleteError("");
      toast.success('Event deleted successfully');
      setRefreshEvents(k => k + 1);
    } else {
      setDeleteDialogOpen(false);
      setEventToDelete(null);
      setDeleteConfirmInput("");
      setDeleteError("");
      toast.error('Failed to delete event');
    }
  };
  const [refreshEvents, setRefreshEvents] = useState(0);
  // Event ids whose ACTIVE/INACTIVE switch is mid-save. The switch is greyed out
  // until the server answers, so a second click cannot fight the first one.
  const [statusSaving, setStatusSaving] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const [newEventName, setNewEventName] = useState("");
  const [newEventDate, setNewEventDate] = useState("");
  const [newInstitutionName, setNewInstitutionName] = useState("");
  const [newInstitutionAddress, setNewInstitutionAddress] = useState("");
  const [newVenue, setNewVenue] = useState("");
  // Logo picked before the event exists: it is uploaded right after saving
  const [newLogoFile, setNewLogoFile] = useState<File | null>(null);
  const [newLogoPreview, setNewLogoPreview] = useState<string | null>(null);
  const [newHasTwoPhases, setNewHasTwoPhases] = useState(false);
  const [newPhases, setNewPhases] = useState<EventPhase[]>(DEFAULT_PHASES);
  const [newSeparateGenders, setNewSeparateGenders] = useState(false);
  // Gender labels for this event in display order, as "Mix,Male,Female"
  const [newGenderOrder, setNewGenderOrder] = useState("Male,Female,Mix");
  const [newEventType, setNewEventType] = useState("PAGEANT");
  const [newFinalistsCount, setNewFinalistsCount] = useState("");
  const [newTieBreakingStrategy, setNewTieBreakingStrategy] = useState("INCLUDE_TIES");
  // One criteria at a time on the judges' live sheet
  const [newSubmitByCriteria, setNewSubmitByCriteria] = useState(false);
  const [formError, setFormError] = useState("");
  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const res = await fetch(getApiUrl("/api/admin/events"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        name: newEventName, 
        date: newEventDate, 
        institutionName: newInstitutionName, 
        institutionAddress: newInstitutionAddress, 
        venue: newVenue,
        hasTwoPhases: newHasTwoPhases,
        phases: newPhases,
        eventType: newEventType,
        // Gender splitting only makes sense for a pageant
        separateGenders: newEventType === "PAGEANT" ? newSeparateGenders : false,
        genderOrder: newGenderOrder,
        genders: parseGenderList(newGenderOrder),
        finalistsCount: newFinalistsCount ? parseInt(newFinalistsCount) : undefined,
        tieBreakingStrategy: newTieBreakingStrategy,
        submitByCriteria: newSubmitByCriteria
      }),
    });
    if (res.ok) {
      // The event now has an id, so the picked logo can be attached to it
      if (newLogoFile) {
        try {
          const created = await res.json();
          const body = new FormData();
          body.append("file", newLogoFile);
          body.append("eventId", String(created.id));
          const logoRes = await fetch(getApiUrl("/api/admin/logo"), { method: "POST", body });
          if (!logoRes.ok) {
            const logoData = await logoRes.json().catch(() => ({}));
            toast.error(logoData.error || "Event saved, but the logo upload failed");
          }
        } catch {
          toast.error("Event saved, but the logo upload failed");
        }
      }
      setOpen(false);
      setNewEventName("");
      setNewEventDate("");
      setNewInstitutionName("");
      setNewInstitutionAddress("");
      setNewVenue("");
      setNewLogoFile(null);
      setNewLogoPreview(null);
      setNewHasTwoPhases(false);
      setNewPhases(DEFAULT_PHASES);
      setNewEventType("PAGEANT");
      setNewSeparateGenders(false);
      setNewGenderOrder("Male,Female,Mix");
      setNewFinalistsCount("");
      setNewTieBreakingStrategy("INCLUDE_TIES");
      setNewSubmitByCriteria(false);
      setFormError("");
      toast.success('Event created successfully');
      const refreshed = await fetch(getApiUrl("/api/admin/events")).then(r => r.json());
      setEvents(refreshed);
    } else {
      setFormError("Failed to create event");
      toast.error('Failed to create event');
    }
  };
  const [events, setEvents] = useState<EventSummary[]>([]);
  // Event backup: one card can be downloading, and one file can be importing,
  // at a time - both flags only drive their button's busy state.
  const [backupId, setBackupId] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Downloads one event and everything under it as a .sql backup file.
  const downloadBackup = async (event: EventSummary) => {
    setBackupId(event.id);
    try {
      const res = await fetch(getApiUrl(`/api/admin/events/${event.id}/backup`));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Backup failed");
      }
      // The file name comes from the server, so the event name is in it.
      const disposition = res.headers.get("content-disposition") || "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const fileName = match ? match[1] : `event-${event.id}-backup.sql`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Backup downloaded");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Backup failed");
    } finally {
      setBackupId(null);
    }
  };

  // Reads a chosen .sql backup and creates a new event from it.
  const handleImportFile = async (changeEvent: React.ChangeEvent<HTMLInputElement>) => {
    const file = changeEvent.target.files?.[0];
    // Clear the input at once so choosing the same file twice works.
    changeEvent.target.value = "";
    if (!file) return;

    setImporting(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(getApiUrl("/api/admin/events/import"), { method: "POST", body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Import failed");
      }
      const counts = data.counts || {};
      toast.success(
        `Restored "${data.name}" - ${counts.contestant || 0} contestants, ${counts.judge || 0} judges, ${counts.score || 0} scores`
      );
      setRefreshEvents(k => k + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import failed");
    } finally {
      setImporting(false);
    }
  };
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchEvents() {
      const res = await fetch(getApiUrl("/api/admin/events")).then(r => r.json());
      setEvents(res);
      setLoading(false);
    }
    fetchEvents();
  }, [refreshEvents]);

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await fetch(getApiUrl("/api/admin/users"));
      if (res.ok) {
        const data = await res.json();
        setUsers(data);
      }
    } catch (error) {
      console.error("Error fetching users:", error);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateUserError("");

    if (!newUsername || !newPassword || !newName) {
      setCreateUserError("All fields are required");
      return;
    }

    try {
      const res = await fetch(getApiUrl("/api/admin/users"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          password: newPassword,
          name: newName,
        }),
      });

      if (res.ok) {
        toast.success("User created successfully");
        setCreateUserDialogOpen(false);
        setNewUsername("");
        setNewPassword("");
        setNewName("");
        setCreateUserError("");
        fetchUsers();
      } else {
        const data = await res.json();
        setCreateUserError(data.error || "Failed to create user");
        toast.error(data.error || "Failed to create user");
      }
    } catch (error) {
      console.error("Error creating user:", error);
      setCreateUserError("Failed to create user");
      toast.error("Failed to create user");
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePasswordError("");

    if (!currentPassword || !newPasswordChange || !confirmPassword) {
      setChangePasswordError("All fields are required");
      return;
    }

    if (newPasswordChange !== confirmPassword) {
      setChangePasswordError("New passwords do not match");
      return;
    }

    try {
      const res = await fetch(getApiUrl("/api/admin/change-password"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newPassword: newPasswordChange,
        }),
      });

      if (res.ok) {
        toast.success("Password changed successfully");
        setChangePasswordDialogOpen(false);
        setCurrentPassword("");
        setNewPasswordChange("");
        setConfirmPassword("");
        setChangePasswordError("");
      } else {
        const data = await res.json();
        setChangePasswordError(data.error || "Failed to change password");
        toast.error(data.error || "Failed to change password");
      }
    } catch (error) {
      console.error("Error changing password:", error);
      setChangePasswordError("Failed to change password");
      toast.error("Failed to change password");
    }
  };

  const handleEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setEditUserError("");

    try {
      const res = await fetch(getApiUrl(`/api/admin/users/${selectedUser.id}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: editUsername,
          name: editName,
        }),
      });

      if (res.ok) {
        toast.success("User updated successfully");
        setEditUserDialogOpen(false);
        setSelectedUser(null);
        setEditUsername("");
        setEditName("");
        setEditUserError("");
        fetchUsers();
      } else {
        const data = await res.json();
        setEditUserError(data.error || "Failed to update user");
        toast.error(data.error || "Failed to update user");
      }
    } catch (error) {
      console.error("Error updating user:", error);
      setEditUserError("Failed to update user");
      toast.error("Failed to update user");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setResetPasswordError("");

    if (!resetPassword) {
      setResetPasswordError("Password is required");
      return;
    }

    try {
      const res = await fetch(getApiUrl(`/api/admin/users/${selectedUser.id}/reset-password`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: resetPassword,
        }),
      });

      if (res.ok) {
        toast.success("Password reset successfully");
        setResetPasswordDialogOpen(false);
        setSelectedUser(null);
        setResetPassword("");
        setResetPasswordError("");
      } else {
        const data = await res.json();
        setResetPasswordError(data.error || "Failed to reset password");
        toast.error(data.error || "Failed to reset password");
      }
    } catch (error) {
      console.error("Error resetting password:", error);
      setResetPasswordError("Failed to reset password");
      toast.error("Failed to reset password");
    }
  };

  const handleDeleteUser = async () => {
    if (!selectedUser) return;

    try {
      const res = await fetch(getApiUrl(`/api/admin/users/${selectedUser.id}`), {
        method: "DELETE",
      });

      if (res.ok) {
        toast.success("User deleted successfully");
        setDeleteUserDialogOpen(false);
        setSelectedUser(null);
        fetchUsers();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to delete user");
      }
    } catch (error) {
      console.error("Error deleting user:", error);
      toast.error("Failed to delete user");
    }
  };

  const openEditUserDialog = (user: User) => {
    setSelectedUser(user);
    setEditUsername(user.username);
    setEditName(user.name);
    setEditUserError("");
    setEditUserDialogOpen(true);
  };

  const openResetPasswordDialog = (user: User) => {
    setSelectedUser(user);
    setResetPassword("");
    setResetPasswordError("");
    setResetPasswordDialogOpen(true);
  };

  const openDeleteUserDialog = (user: User) => {
    setSelectedUser(user);
    setDeleteUserDialogOpen(true);
  };

  return (
    <div className="admin-gray min-h-screen bg-muted flex items-start justify-center p-1.5 sm:p-3 lg:p-4 h-[100dvh] sm:h-[90vh]">
      {/* Main Content */}
      <div className="w-[96vw] sm:w-[90vw] max-w-[96vw] sm:max-w-[90vw] h-full flex flex-col">
        <Card className="app-dense h-full min-h-0 flex flex-col">
          <CardHeader className="sticky top-0 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 z-10 border-b flex-shrink-0 flex flex-col gap-1.5 sm:flex-row sm:justify-between sm:items-center sm:gap-0 px-2.5 sm:px-4 lg:px-6 py-3 sm:py-4">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 w-full min-w-0">
              <CardTitle className="flex min-w-0 items-center gap-1.5 text-base sm:text-lg lg:text-xl">
                <Gauge className="w-5 h-5 shrink-0" /> <span className="truncate">Dashboard</span>
              </CardTitle>
              <div className="flex flex-wrap gap-1.5 sm:gap-2 min-w-0 items-center justify-end">
                <ThemeToggle />
                <AdminChatFab />
                <Sheet>
                  <SheetTrigger asChild>
                    <Button variant="outline" className="h-8 px-2 text-xs sm:h-9 sm:px-3 sm:text-sm">
                      <Users className="w-4 h-4" />
                      <span className="hidden md:inline">Users</span>
                    </Button>
                  </SheetTrigger>
                  <SheetContent side="right" className="overflow-y-auto p-4">
                    <SheetHeader>
                      <SheetTitle className="flex items-center gap-2">
                        <Users className="w-5 h-5" />
                        User Management
                      </SheetTitle>
                    </SheetHeader>
                    <div className="mt-6 space-y-6">
                      {/* Action Buttons */}
                      <div className="flex gap-2">
                        <Dialog open={changePasswordDialogOpen} onOpenChange={setChangePasswordDialogOpen}>
                          <DialogTrigger asChild>
                            <Button variant="outline" size="sm" className="flex-1">
                              <Key className="w-4 h-4 mr-2" />
                              Change Password
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-[425px]">
                            <DialogHeader>
                              <DialogTitle className="flex items-center gap-2">
                                <Key className="w-5 h-5" />
                                Change Password
                              </DialogTitle>
                            </DialogHeader>
                            <form onSubmit={handleChangePassword} className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium mb-1">Current Password</label>
                                <Input
                                  type="password"
                                  value={currentPassword}
                                  onChange={(e) => setCurrentPassword(e.target.value)}
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">New Password</label>
                                <Input
                                  type="password"
                                  value={newPasswordChange}
                                  onChange={(e) => setNewPasswordChange(e.target.value)}
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">Confirm New Password</label>
                                <Input
                                  type="password"
                                  value={confirmPassword}
                                  onChange={(e) => setConfirmPassword(e.target.value)}
                                  required
                                />
                              </div>
                              {changePasswordError && (
                                <p className="text-sm text-destructive">{changePasswordError}</p>
                              )}
                              <div className="flex justify-end gap-2">
                                <DialogClose asChild>
                                  <Button type="button" variant="outline">
                                    Cancel
                                  </Button>
                                </DialogClose>
                                <Button type="submit">Change Password</Button>
                              </div>
                            </form>
                          </DialogContent>
                        </Dialog>
                        <Dialog open={createUserDialogOpen} onOpenChange={setCreateUserDialogOpen}>
                          <DialogTrigger asChild>
                            <Button size="sm" className="flex-1">
                              <Plus className="w-4 h-4 mr-2" />
                              Add User
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="sm:max-w-[425px]">
                            <DialogHeader>
                              <DialogTitle className="flex items-center gap-2">
                                <Plus className="w-5 h-5" />
                                Create New User
                              </DialogTitle>
                            </DialogHeader>
                            <form onSubmit={handleCreateUser} className="space-y-4">
                              <div>
                                <label className="block text-sm font-medium mb-1">Full Name</label>
                                <Input
                                  type="text"
                                  value={newName}
                                  onChange={(e) => setNewName(e.target.value)}
                                  placeholder="Enter full name"
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">Username</label>
                                <Input
                                  type="text"
                                  value={newUsername}
                                  onChange={(e) => setNewUsername(e.target.value)}
                                  placeholder="Enter username"
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-sm font-medium mb-1">Password</label>
                                <Input
                                  type="password"
                                  value={newPassword}
                                  onChange={(e) => setNewPassword(e.target.value)}
                                  placeholder="Enter password"
                                  required
                                />
                              </div>
                              {createUserError && <p className="text-sm text-destructive">{createUserError}</p>}
                              <div className="flex justify-end gap-2">
                                <DialogClose asChild>
                                  <Button type="button" variant="outline">
                                    Cancel
                                  </Button>
                                </DialogClose>
                                <Button type="submit">Create User</Button>
                              </div>
                            </form>
                          </DialogContent>
                        </Dialog>
                      </div>
                      
                      {/* Users List */}
                      <div className="space-y-2">
                        {users.length === 0 ? (
                          <div className="text-center p-8 text-muted-foreground border rounded-lg">
                            No users found
                          </div>
                        ) : (
                          users.map((user) => (
                            <div key={user.id} className="border rounded-lg p-3 hover:bg-muted/50 flex items-center justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <div className="font-medium truncate">{user.username}</div>
                              </div>
                              <div className="flex gap-1">
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 p-0"
                                  onClick={() => openEditUserDialog(user)}
                                  title="Edit user"
                                >
                                  <Edit className="w-4 h-4" />
                                </Button>
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 p-0"
                                  onClick={() => openResetPasswordDialog(user)}
                                  title="Reset password"
                                >
                                  <Key className="w-4 h-4" />
                                </Button>
                                <Button 
                                  variant="ghost" 
                                  size="sm" 
                                  className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                                  onClick={() => openDeleteUserDialog(user)}
                                  title="Delete user"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      {/* Edit User Dialog */}
                      <Dialog open={editUserDialogOpen} onOpenChange={setEditUserDialogOpen}>
                        <DialogContent className="sm:max-w-[425px]">
                          <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                              <Edit className="w-5 h-5" />
                              Edit User
                            </DialogTitle>
                          </DialogHeader>
                          <form onSubmit={handleEditUser} className="space-y-4">
                            <div>
                              <label className="block text-sm font-medium mb-1">Username</label>
                              <Input
                                type="text"
                                value={editUsername}
                                onChange={(e) => setEditUsername(e.target.value)}
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-sm font-medium mb-1">Full Name</label>
                              <Input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                required
                              />
                            </div>
                            {editUserError && <p className="text-sm text-destructive">{editUserError}</p>}
                            <div className="flex justify-end gap-2">
                              <DialogClose asChild>
                                <Button type="button" variant="outline">
                                  Cancel
                                </Button>
                              </DialogClose>
                              <Button type="submit">Save Changes</Button>
                            </div>
                          </form>
                        </DialogContent>
                      </Dialog>

                      {/* Reset Password Dialog */}
                      <Dialog open={resetPasswordDialogOpen} onOpenChange={setResetPasswordDialogOpen}>
                        <DialogContent className="sm:max-w-[425px]">
                          <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                              <Key className="w-5 h-5" />
                              Reset Password for {selectedUser?.username}
                            </DialogTitle>
                          </DialogHeader>
                          <form onSubmit={handleResetPassword} className="space-y-4">
                            <div>
                              <label className="block text-sm font-medium mb-1">New Password</label>
                              <Input
                                type="password"
                                value={resetPassword}
                                onChange={(e) => setResetPassword(e.target.value)}
                                placeholder="Enter new password"
                                required
                              />
                            </div>
                            {resetPasswordError && <p className="text-sm text-destructive">{resetPasswordError}</p>}
                            <div className="flex justify-end gap-2">
                              <DialogClose asChild>
                                <Button type="button" variant="outline">
                                  Cancel
                                </Button>
                              </DialogClose>
                              <Button type="submit">Reset Password</Button>
                            </div>
                          </form>
                        </DialogContent>
                      </Dialog>

                      {/* Delete User Dialog */}
                      <AlertDialog open={deleteUserDialogOpen} onOpenChange={setDeleteUserDialogOpen}>
                        <AlertDialogContent className="sm:max-w-[425px]">
                          <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2">
                              <Trash2 className="w-5 h-5 text-destructive" />
                              Delete User
                            </AlertDialogTitle>
                          </AlertDialogHeader>
                          <div className="mb-4">
                            Are you sure you want to delete user <span className="font-semibold">{selectedUser?.username}</span>?
                            <br />
                            <span className="text-destructive font-semibold">This action cannot be undone.</span>
                          </div>
                          <div className="flex gap-2 justify-end">
                            <AlertDialogCancel asChild>
                              <Button type="button" variant="outline">Cancel</Button>
                            </AlertDialogCancel>
                            <AlertDialogAction asChild>
                              <Button type="button" variant="destructive" onClick={handleDeleteUser}>
                                Delete
                              </Button>
                            </AlertDialogAction>
                          </div>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </SheetContent>
                </Sheet>
                {/* Import: reads a backup file back in as a brand new event. */}
                <Button variant="outline" className="h-8 px-2 text-xs sm:h-9 sm:px-3 sm:text-sm" onClick={() => importInputRef.current?.click()} disabled={importing}>
                  <Upload className="w-4 h-4" />
                  <span className="hidden md:inline">{importing ? "Importing..." : "Import Backup"}</span>
                </Button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".sql,text/plain,application/sql"
                  className="hidden"
                  onChange={handleImportFile}
                />
                <Dialog open={open} onOpenChange={setOpen}>
                  <DialogTrigger asChild>
                    <Button variant="default" className="h-8 px-2 text-xs sm:h-9 sm:px-3 sm:text-sm">
                      <Plus className="w-4 h-4" /> <span className="hidden md:inline">New Event</span>
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-md w-full">
                  <DialogHeader>
                    <DialogTitle>New Event</DialogTitle>
                  </DialogHeader>
                  <form onSubmit={handleAddEvent} className="space-y-4">
                    <div>
                      <Input
                        placeholder="Event Name"
                        value={newEventName}
                        onChange={e => setNewEventName(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <Input
                        placeholder="Institution Name"
                        value={newInstitutionName}
                        onChange={e => setNewInstitutionName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Input
                        placeholder="Institution Address"
                        value={newInstitutionAddress}
                        onChange={e => setNewInstitutionAddress(e.target.value)}
                      />
                    </div>
                    <div>
                      <Input
                        placeholder="Venue"
                        value={newVenue}
                        onChange={e => setNewVenue(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="text-sm font-medium">Institution Logo</label>
                      <div className="mt-2 flex items-center gap-3">
                        {/* A hidden logo file is chosen here, so next/image cannot help */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={
                            newLogoPreview
                              ? newLogoPreview
                              : `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/favicon.ico`
                          }
                          alt="Institution logo"
                          className="h-16 w-16 rounded border object-contain bg-white"
                        />
                        <div className="flex flex-col gap-2">
                          <input
                            id="new-logo-input"
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
                            className="hidden"
                            onChange={e => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              if (newLogoPreview) URL.revokeObjectURL(newLogoPreview);
                              setNewLogoFile(file);
                              setNewLogoPreview(URL.createObjectURL(file));
                            }}
                          />
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => document.getElementById("new-logo-input")?.click()}
                            >
                              Choose Logo
                            </Button>
                            {newLogoPreview && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  URL.revokeObjectURL(newLogoPreview);
                                  setNewLogoFile(null);
                                  setNewLogoPreview(null);
                                }}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                          <span className="text-xs text-muted-foreground">
                            PNG, JPG, WEBP or SVG, up to 2 MB. Used on printed results.
                          </span>
                        </div>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="event-type" className="text-sm font-medium">Event Category</label>
                      <Select value={newEventType} onValueChange={setNewEventType}>
                        <SelectTrigger id="event-type">
                          <SelectValue placeholder="Select event category" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="PAGEANT">Pageant</SelectItem>
                          <SelectItem value="GENERAL">General</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {newEventType === "PAGEANT" && (
                      <div className="flex items-center space-x-2">
                        <Switch
                          id="separate-genders"
                          checked={newSeparateGenders}
                          onCheckedChange={setNewSeparateGenders}
                        />
                        <label htmlFor="separate-genders" className="text-sm font-medium">
                          Separate judging by gender
                        </label>
                      </div>
                    )}
                    {newEventType === "PAGEANT" && (
                      <div className="space-y-1">
                        <label htmlFor="gender-order" className="text-sm font-medium">
                          Genders and their order on the judges&apos; sheet
                        </label>
                        <GenderOrderSelect id="gender-order" value={newGenderOrder} onChange={setNewGenderOrder} />
                        <p className="text-xs text-muted-foreground">
                          The first gender appears at the top of the live scoring sheet.
                        </p>
                      </div>
                    )}
                    <div className="flex items-start space-x-2">
                      <Switch
                        id="submit-by-criteria"
                        checked={newSubmitByCriteria}
                        onCheckedChange={setNewSubmitByCriteria}
                      />
                      <label htmlFor="submit-by-criteria" className="text-sm font-medium leading-snug">
                        Submit one criteria at a time
                        <span className="block text-xs font-normal text-muted-foreground">
                          The judge fills every contestant for one main criteria, then submits it
                          before moving to the next.
                        </span>
                      </label>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Switch
                        id="has-two-phases"
                        checked={newHasTwoPhases}
                        onCheckedChange={setNewHasTwoPhases}
                      />
                      <label htmlFor="has-two-phases" className="text-sm font-medium">
                        Contest has more than one phase
                      </label>
                    </div>
                    <PhaseEditor value={newPhases} onChange={setNewPhases} />
                    {newHasTwoPhases && (
                      <div>
                        <Input
                          type="number"
                          placeholder="Number of finalists advancing to final phase"
                          value={newFinalistsCount}
                          onChange={e => setNewFinalistsCount(e.target.value)}
                          min="1"
                          max="20"
                        />
                      </div>
                    )}
                    {newHasTwoPhases && (
                      <div>
                        <label htmlFor="tie-breaking-strategy" className="text-sm font-medium">
                          Tie-breaking Strategy for Finalists Selection
                        </label>
                        <Select value={newTieBreakingStrategy} onValueChange={setNewTieBreakingStrategy}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select tie-breaking strategy" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="INCLUDE_TIES">Include Ties (Allow more finalists if tied)</SelectItem>
                            <SelectItem value="TOTAL_SCORE">Use Total Score as Tiebreaker</SelectItem>
                            <SelectItem value="CONTESTANT_NUMBER">Use Contestant Number as Tiebreaker</SelectItem>
                            <SelectItem value="MANUAL_SELECTION">Manual Selection Required</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div>
                      <Input
                        type="date"
                        value={newEventDate}
                        onChange={e => setNewEventDate(e.target.value)}
                        required
                      />
                    </div>
                    {formError && <div className="text-destructive text-sm">{formError}</div>}
                    <div className="flex gap-2 justify-end">
                      <DialogClose asChild>
                        <Button type="button" variant="outline">Cancel</Button>
                      </DialogClose>
                      <Button type="submit">Create Event</Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            </div>
            </div>
          </CardHeader>
          <CardContent data-keep-scroll="admin-events-list" className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-4 lg:px-6 pb-3 pt-1.5 sm:pt-2">
            <Tabs value={dashboardTab} onValueChange={setDashboardTab} className="h-full flex flex-col">
            <TabsContent value="events" className="h-full min-h-0">
            {loading ? (
              <div className="text-center py-8">Loading events...</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
                {events.length === 0 ? (
                  <div className="col-span-2 text-center text-muted-foreground py-8">No events found.</div>
                ) : (
                  events.map(event => (
                    <Card
                      key={event.id}
                      className={`transition-all border shadow-sm p-2 cursor-pointer
                        ${event.status && event.status.toLowerCase() === 'active'
                          ? 'border-green-500/60 bg-card ring-1 ring-green-500/20 shadow-md'
                          : 'border-muted-foreground/30 bg-muted/40 opacity-70 hover:opacity-100'}
                      `}
                      onClick={() => {
                        // Don't navigate if any dialogs are open
                        if (editDialogOpen || deleteDialogOpen) return;
                        const basePath = typeof window !== 'undefined' ? window.location.pathname.split('/admin')[0] : '';
                        window.location.href = `${basePath}/admin/events/${event.id}`;
                      }}
                    >
                      <CardHeader className="p-1 pb-0 relative">
                        <div className="flex items-center gap-1">
                          <CardTitle className={`flex items-center gap-1 text-sm font-semibold
                            ${event.status && event.status.toLowerCase() === 'active' ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}
                          `}>
                            {event.status && event.status.toLowerCase() === 'active' ? (
                              <Trophy className="w-4 h-4 text-green-600 dark:text-green-400" />
                            ) : (
                              <Trophy className="w-4 h-4 text-muted-foreground" />
                            )}
                            <span>{event.name}</span>
                          </CardTitle>
                        </div>
                        <div className="mt-0.5">
                          <span className="text-xs text-muted-foreground">
                            {new Date(event.date).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })} • {event.venue}
                          </span>
                        </div>
                        <div className="mt-0.5">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-semibold ${event.status && event.status.toUpperCase() === "ACTIVE" ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}`}
                          >
                            <span
                              className={`inline-block w-1.5 h-1.5 rounded-full ${event.status && event.status.toUpperCase() === "ACTIVE" ? "bg-green-500" : "bg-gray-400"}`}
                            />
                            {event.status && event.status.toUpperCase() === "ACTIVE" ? "Active" : "Inactive"}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between w-full">
                          <div className="flex items-center gap-1">
                            <Switch
                              checked={event.status && event.status.toUpperCase() === "ACTIVE" ? true : false}
                              disabled={statusSaving.includes(event.id)}
                              onCheckedChange={async (checked) => {
                                const nextStatus = checked ? "ACTIVE" : "INACTIVE";
                                setStatusSaving(ids => [...ids, event.id]);
                                // The new status shows on the card straight away,
                                // so the switch cannot look stuck while saving.
                                setEvents(current => current.map(e => e.id === event.id ? { ...e, status: nextStatus } : e));
                                try {
                                  const res = await fetch(getApiUrl(`/api/admin/events/${event.id}`), {
                                    method: "PUT",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      name: event.name,
                                      date: event.date,
                                      status: nextStatus,
                                      institutionName: event.institutionName,
                                      institutionAddress: event.institutionAddress,
                                      venue: event.venue
                                    })
                                  });
                                  if (!res.ok) {
                                    throw new Error("Failed to update event status");
                                  }
                                  toast.success(nextStatus === "ACTIVE" ? "Event activated" : "Event deactivated");
                                } catch {
                                  // Put the card back the way it was on failure.
                                  setEvents(current => current.map(e => e.id === event.id ? { ...e, status: event.status } : e));
                                  toast.error("Failed to update event status");
                                } finally {
                                  setStatusSaving(ids => ids.filter(id => id !== event.id));
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span className={`text-xs font-medium ml-2 ${event.status && event.status.toUpperCase() === "ACTIVE" ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}`}>
                              {event.status && event.status.toUpperCase() === "ACTIVE" ? "Active" : "Inactive"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button variant="outline" title="Download backup (.sql)" onClick={e => {e.stopPropagation(); downloadBackup(event);}} className="flex items-center gap-1" size="sm" disabled={backupId === event.id}><Download className="w-4 h-4" /></Button>
                            <Button variant="outline" onClick={e => {e.stopPropagation(); openEditDialog(event);}} className="flex items-center gap-1" size="sm"><Edit className="w-4 h-4" /></Button>
                            <Button variant="destructive" onClick={e => {e.stopPropagation(); handleDeleteClick(event);}} size="sm"><Trash2 className="w-4 h-4" /></Button>
                          </div>
                        </div>
                        {/* Edit Event Dialog - only open for selected event */}
                        {editDialogOpen && editEvent?.id === event.id && (
                          <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
                            <DialogContent className="max-w-md w-full">
                              <DialogHeader>
                                <DialogTitle>Edit Event</DialogTitle>
                              </DialogHeader>
                              <form onSubmit={handleEditEvent} className="space-y-4">
                                <div>
                                  <Input
                                    placeholder="Event Name"
                                    value={editEventName}
                                    onChange={e => setEditEventName(e.target.value)}
                                    required
                                  />
                                </div>
                                <div>
                                  <Input
                                    placeholder="Institution Name"
                                    value={editInstitutionName}
                                    onChange={e => setEditInstitutionName(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <Input
                                    placeholder="Institution Address"
                                    value={editInstitutionAddress}
                                    onChange={e => setEditInstitutionAddress(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <Input
                                    placeholder="Venue"
                                    value={editVenue}
                                    onChange={e => setEditVenue(e.target.value)}
                                  />
                                </div>
                                <div>
                                  <label className="text-sm font-medium">Institution Logo</label>
                                  <div className="mt-2 flex items-center gap-3">
                                    {/* An uploaded logo, not known at build time */}
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={logoDisplaySrc(editLogoUrl)}
                                      alt="Institution logo"
                                      className="h-16 w-16 rounded border object-contain bg-white"
                                    />
                                    <div className="flex flex-col gap-2">
                                      <input
                                        id={`edit-logo-input-${event.id}`}
                                        type="file"
                                        accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
                                        className="hidden"
                                        onChange={e => {
                                          const file = e.target.files?.[0];
                                          if (file) handleLogoUpload(event.id, file);
                                          e.target.value = "";
                                        }}
                                      />
                                      <div className="flex gap-2">
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          disabled={logoUploading}
                                          onClick={() => document.getElementById(`edit-logo-input-${event.id}`)?.click()}
                                        >
                                          {logoUploading ? "Uploading..." : "Upload Logo"}
                                        </Button>
                                        {editLogoUrl && (
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={logoUploading}
                                            onClick={() => handleLogoRemove(event.id)}
                                          >
                                            Remove
                                          </Button>
                                        )}
                                      </div>
                                      <span className="text-xs text-muted-foreground">
                                        PNG, JPG, WEBP or SVG, up to 2 MB. Used on printed results.
                                      </span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center space-x-2">
                                  <Switch
                                    id={`edit-has-two-phases-${event.id}`}
                                    checked={editHasTwoPhases}
                                    onCheckedChange={setEditHasTwoPhases}
                                  />
                                  <label htmlFor={`edit-has-two-phases-${event.id}`} className="text-sm font-medium">
                                    Contest has more than one phase
                                  </label>
                                </div>
                                <PhaseEditor
                                  value={editPhases}
                                  onChange={setEditPhases}
                                  lockedPhaseIds={editLockedPhases}
                                />
                                {editHasTwoPhases && (
                                  <div>
                                    <Input
                                      type="number"
                                      placeholder="Number of finalists advancing to final phase"
                                      value={editFinalistsCount}
                                      onChange={e => setEditFinalistsCount(e.target.value)}
                                      min="1"
                                      max="20"
                                    />
                                  </div>
                                )}
                                {editHasTwoPhases && (
                                  <div>
                                    <label htmlFor={`edit-tie-breaking-strategy-${event.id}`} className="text-sm font-medium">
                                      Tie-breaking Strategy for Finalists Selection
                                    </label>
                                    <Select value={editTieBreakingStrategy} onValueChange={setEditTieBreakingStrategy}>
                                      <SelectTrigger>
                                        <SelectValue placeholder="Select tie-breaking strategy" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="INCLUDE_TIES">Include Ties (Allow more finalists if tied)</SelectItem>
                                        <SelectItem value="TOTAL_SCORE">Use Total Score as Tiebreaker</SelectItem>
                                        <SelectItem value="CONTESTANT_NUMBER">Use Contestant Number as Tiebreaker</SelectItem>
                                        <SelectItem value="MANUAL_SELECTION">Manual Selection Required</SelectItem>
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                                <div>
                                  <label htmlFor={`edit-event-type-${event.id}`} className="text-sm font-medium">Event Category</label>
                                  <Select value={editEventType} onValueChange={setEditEventType}>
                                    <SelectTrigger id={`edit-event-type-${event.id}`}>
                                      <SelectValue placeholder="Select event category" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="PAGEANT">Pageant</SelectItem>
                                      <SelectItem value="GENERAL">General</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>
                                {editEventType === "PAGEANT" && (
                                  <div className="flex items-center space-x-2">
                                    <Switch
                                      id={`edit-separate-genders-${event.id}`}
                                      checked={editSeparateGenders}
                                      onCheckedChange={setEditSeparateGenders}
                                    />
                                    <label htmlFor={`edit-separate-genders-${event.id}`} className="text-sm font-medium">
                                      Separate judging by gender
                                    </label>
                                  </div>
                                )}
                                {editEventType === "PAGEANT" && (
                                  <div className="space-y-1">
                                    <label htmlFor={`edit-gender-order-${event.id}`} className="text-sm font-medium">
                                      Genders and their order on the judges&apos; sheet
                                    </label>
                                    <GenderOrderSelect
                                      id={`edit-gender-order-${event.id}`}
                                      value={editGenderOrder}
                                      onChange={setEditGenderOrder}
                                    />
                                    <p className="text-xs text-muted-foreground">
                                      The first gender appears at the top of the live scoring sheet.
                                    </p>
                                  </div>
                                )}
                                {editEventType === "PAGEANT" && !editSeparateGenders && (
                                  <div className="space-y-1">
                                    <label htmlFor={`edit-representing-order-${event.id}`} className="text-sm font-medium">
                                      Order of the representing groups on the judges&apos; sheet
                                    </label>
                                    <RepresentingOrderSelect
                                      id={`edit-representing-order-${event.id}`}
                                      labels={editRepresentingLabels}
                                      value={editRepresentingOrder}
                                      onChange={setEditRepresentingOrder}
                                    />
                                    <p className="text-xs text-muted-foreground">
                                      Used when a judge sorts the sheet by Representing.
                                    </p>
                                  </div>
                                )}
                                <div className="flex items-start space-x-2">
                                  <Switch
                                    id={`edit-allow-single-submit-${event.id}`}
                                    checked={editSubmitByCriteria}
                                    onCheckedChange={setEditSubmitByCriteria}
                                  />
                                  <label htmlFor={`edit-allow-single-submit-${event.id}`} className="text-sm font-medium leading-snug">
                                    Quick submit, one contestant at a time
                                    <span className="block text-xs font-normal text-muted-foreground">
                                      Keeps the Submit button on each contestant&apos;s row beside the
                                      Submit Score picker.
                                    </span>
                                  </label>
                                </div>
                                {false && (
                                  <div className="space-y-1">
                                    <label className="text-sm font-medium">
                                      Which criteria the judge&apos;s sheet shows
                                    </label>
                                    <CriteriaScopeSelect
                                      eventId={event.id}
                                      value={editSubmitCriteriaIds}
                                      onChange={setEditSubmitCriteriaIds}
                                    />
                                    <p className="text-xs text-muted-foreground">
                                      Tick only the criteria scored at this stage. Leave all unticked to go
                                      through every criteria.
                                    </p>
                                  </div>
                                )}
                                <div>
                                  <Input
                                    type="date"
                                    value={editEventDate}
                                    onChange={e => setEditEventDate(e.target.value)}
                                    required
                                  />
                                </div>
                                {editFormError && <div className="text-destructive text-sm">{editFormError}</div>}
                                <div className="flex gap-2 justify-end">
                                  <DialogClose asChild>
                                    <Button type="button" variant="outline">Cancel</Button>
                                  </DialogClose>
                                  <Button type="submit">Save Changes</Button>
                                </div>
                              </form>
                            </DialogContent>
                          </Dialog>
                        )}
                        {/* Delete Confirmation Dialog - only open for selected event */}
                        {deleteDialogOpen && eventToDelete?.id === event.id && (
                          <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
                            <AlertDialogContent className="max-w-md w-full">
                              <AlertDialogHeader>
                                <AlertDialogTitle>Delete Event</AlertDialogTitle>
                              </AlertDialogHeader>
                              <div className="mb-2">
                                Are you sure you want to delete the event <span className="font-semibold">{eventToDelete?.name}</span>?<br />
                                <span className="text-destructive font-semibold">This will also permanently delete all contestants, judges, criteria, and scores for this event. This action cannot be undone.</span>
                              </div>
                              <div className="mb-2">
                                Please type <span className="font-mono font-semibold">{eventToDelete?.name}</span> to confirm:
                              </div>
                              <Input
                                value={deleteConfirmInput}
                                onChange={e => setDeleteConfirmInput(e.target.value)}
                                placeholder="Type event name to confirm"
                                autoFocus
                                className="mb-2"
                                disabled={!eventToDelete}
                              />
                              {deleteError && <div className="text-destructive text-sm mb-2">{deleteError}</div>}
                              <div className="flex gap-2 justify-end mt-2">
                                <AlertDialogCancel asChild>
                                  <Button type="button" variant="outline" onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
                                </AlertDialogCancel>
                                <AlertDialogAction asChild>
                                  <Button
                                    type="button"
                                    variant="destructive"
                                    onClick={handleConfirmDelete}
                                    disabled={!eventToDelete || deleteConfirmInput !== eventToDelete?.name}
                                  >
                                    Delete
                                  </Button>
                                </AlertDialogAction>
                              </div>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}
                      </CardHeader>
                    </Card>
                  ))
                )}
              </div>
            )}
            </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </div>
      {/* Bottom centre, so toasts stay clear of the header chat button. */}
      <Toaster position="bottom-center" />
      <ScrollKeeper />
    </div>
  );
}