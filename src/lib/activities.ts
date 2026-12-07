import { supabase } from "./supabase";

/*
 * School activities are attendance-based: one activity date = 8 hours.
 * Students upload the activity and a proof (photo or PDF); an admin approves it.
 * Only approved hours count toward the 50 required, and they never mix with DTR hours.
 */

export const ACT_KEY = "ojt_school_activities";
export const ACTIVITY_BUCKET = "activity-proofs";

/** One attendance is always worth this many hours. */
export const HOURS_PER_ATTENDANCE = 8;
/** Every student needs this many school-activity hours. Fixed for the whole batch. */
export const ACTIVITY_REQUIRED_HOURS = 50;

export type ActivityStatus = "Pending" | "Approved" | "Rejected";

export type SchoolActivity = {
  id: string;
  studentId: string;
  title: string;
  activityDate: string; // YYYY-MM-DD
  hours: number;
  proofPath: string;
  proofName?: string;
  /** Signed URL for the uploaded file. Made at load time; not saved to the database. */
  proof?: string;
  status: ActivityStatus;
  reviewedOn?: string;
  rejectionReason?: string;
  submittedOn?: string; // YYYY-MM-DD, from created_at
};

/** Hours from entries an admin has approved (before the 50-hour cap). */
export function approvedHours(list: SchoolActivity[]): number {
  return list
    .filter((a) => a.status === "Approved")
    .reduce((sum, a) => sum + a.hours, 0);
}

/** Approved hours that count toward the requirement (capped at 50). */
export function countedHours(list: SchoolActivity[]): number {
  return Math.min(ACTIVITY_REQUIRED_HOURS, approvedHours(list));
}

export function pendingCount(list: SchoolActivity[]): number {
  return list.filter((a) => a.status === "Pending").length;
}

export function isImageProof(a: SchoolActivity): boolean {
  return !/\.pdf$/i.test(a.proofPath);
}

/* ---------- proof upload ---------- */

const MAX_IMAGE_EDGE = 1600; // px on the longest side
const TARGET_BYTES = 300 * 1024; // shrink a photo until it is about this small
const MAX_FILE_BYTES = 5 * 1024 * 1024; // PDFs and final images

export type PreparedProof = {
  blob: Blob;
  ext: "jpg" | "pdf";
  contentType: string;
  name: string;
};

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That image could not be opened. Please choose another file."));
    };
    img.src = url;
  });
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not prepare the photo."))),
      "image/jpeg",
      quality
    );
  });
}

/**
 * Shrinks a photo in the browser so 122 students' proofs stay well inside the
 * free storage limit, and leaves PDFs as they are. Throws a message fit to show.
 */
export async function prepareProof(file: File): Promise<PreparedProof> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (isPdf) {
    if (file.size > MAX_FILE_BYTES) {
      throw new Error("That PDF is too large. Please keep it under 5 MB.");
    }
    return {
      blob: file,
      ext: "pdf",
      contentType: "application/pdf",
      name: file.name,
    };
  }

  if (!file.type.startsWith("image/")) {
    throw new Error("Please upload a photo (JPG or PNG) or a PDF.");
  }

  const img = await loadImage(file);
  const longest = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = longest > MAX_IMAGE_EDGE ? MAX_IMAGE_EDGE / longest : 1;
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not prepare the photo.");
  ctx.fillStyle = "#fff"; // transparent PNGs become white, not black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let quality = 0.85;
  let blob = await toJpeg(canvas, quality);
  while (blob.size > TARGET_BYTES && quality > 0.5) {
    quality -= 0.1;
    blob = await toJpeg(canvas, quality);
  }
  if (blob.size > MAX_FILE_BYTES) {
    throw new Error("That photo is too large even after resizing. Please choose a smaller one.");
  }

  return {
    blob,
    ext: "jpg",
    contentType: "image/jpeg",
    name: file.name.replace(/\.[^.]+$/, "") + ".jpg",
  };
}

/** Uploads the prepared proof and returns its Storage path plus a fresh signed URL. */
export async function uploadProof(
  studentId: string,
  prepared: PreparedProof
): Promise<{ path: string; url: string }> {
  const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const path = `${studentId}/${id}.${prepared.ext}`;
  const { error } = await supabase.storage
    .from(ACTIVITY_BUCKET)
    .upload(path, prepared.blob, { contentType: prepared.contentType });
  if (error) throw error;

  const { data, error: signError } = await supabase.storage
    .from(ACTIVITY_BUCKET)
    .createSignedUrl(path, 60 * 60 * 24 * 7);
  if (signError || !data) throw signError ?? new Error("no signed URL");
  return { path, url: data.signedUrl };
}

/** Best effort: a file left behind is harmless. */
export function deleteProof(path: string) {
  if (!path) return;
  void supabase.storage.from(ACTIVITY_BUCKET).remove([path]);
}
