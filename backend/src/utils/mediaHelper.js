import fs from "fs/promises";
import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const VALID_MEDIA_TYPES = new Set(["image", "video"]);

export const cleanupTempFiles = (files) =>
  Promise.all((files || []).map((f) => fs.unlink(f.path).catch(() => {})));

export const destroyCloudinaryMedia = async (items) => {
  if (!items || items.length === 0) return;
  const results = await Promise.allSettled(
    items.map((m) =>
      cloudinary.uploader.destroy(m.publicId, { resource_type: m.type }),
    ),
  );
  results.forEach((res, idx) => {
    if (res.status === "rejected") {
      console.error(
        JSON.stringify({
          level: "error",
          event: "cloudinary_destroy_failed",
          publicId: items[idx]?.publicId,
          reason: res.reason?.message ?? String(res.reason),
        }),
      );
    }
  });
};

export const uploadMediaFiles = async (files, folder) => {
  if (!files || files.length === 0) return [];
  const settled = await Promise.allSettled(
    files.map((file) =>
      cloudinary.uploader.upload(file.path, {
        folder,
        resource_type: "auto",
      }),
    ),
  );
  const uploaded = settled
    .filter((r) => r.status === "fulfilled")
    .map((r) => ({
      url: r.value.secure_url,
      type: r.value.resource_type,
      publicId: r.value.public_id,
    }));

  const failed = settled.find((r) => r.status === "rejected");
  if (failed) {
    if (uploaded.length > 0) await destroyCloudinaryMedia(uploaded);
    throw failed.reason;
  }

  if (uploaded.some((m) => !VALID_MEDIA_TYPES.has(m.type))) {
    await destroyCloudinaryMedia(uploaded);
    const err = new Error("Chỉ hỗ trợ tệp hình ảnh và video hợp lệ");
    err.status = 400;
    throw err;
  }

  return uploaded;
};
