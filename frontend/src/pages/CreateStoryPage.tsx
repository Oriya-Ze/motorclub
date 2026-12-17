import { Camera, Clapperboard, Clock, Image as ImageIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import ImageCropModal from "@/components/ImageCropModal";
import PageHeading from "@/components/PageHeading";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { isImageFile } from "@/lib/cropImage";
import { VIDEO_UPLOADS_ENABLED } from "@/lib/mediaUpload";

export default function CreateStoryPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);

  const publishStory = async (file: File, mediaType: "image" | "video") => {
    setUploading(true);
    try {
      const result = await api.uploadMedia(file, "story");
      await api.createStory({
        media_url: result.reference,
        media_type: mediaType,
      });
      toast.success(t("storyCreated"));
      navigate("/");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("error"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      if (cameraRef.current) cameraRef.current.value = "";
    }
  };

  const handleFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;

    if (file.type.startsWith("video/")) {
      if (!VIDEO_UPLOADS_ENABLED) {
        toast.error(t("apiErrors.videoUploadsDisabled"));
        return;
      }
      await publishStory(file, "video");
      return;
    }

    if (isImageFile(file)) {
      setCropFile(file);
      return;
    }

    toast.error(t("error"));
  };

  const handleCroppedImage = async (cropped: File) => {
    setCropFile(null);
    await publishStory(cropped, "image");
  };

  return (
    <>
      {cropFile && (
        <ImageCropModal
          file={cropFile}
          purpose="story"
          onConfirm={handleCroppedImage}
          onCancel={() => {
            setCropFile(null);
            if (fileRef.current) fileRef.current.value = "";
          }}
        />
      )}
      {/* A phone-shaped frame shows what a story is before choosing a file: full-screen, 24 hours. Two ways in:
          the camera (on phones) and the gallery. */}
      <div className="mx-auto max-w-sm space-y-4 py-2 sm:py-4">
        <PageHeading className="text-center" subtitle={t("storyDesc")}>
          {t("createStory")}
        </PageHeading>
        <div className="glass-card relative mx-auto flex aspect-[9/16] w-full max-w-[200px] flex-col sm:max-w-[260px] items-center justify-center gap-4 overflow-hidden rounded-3xl p-6 text-center">
          <div
            aria-hidden
            className="absolute inset-0 opacity-60"
            style={{ background: "radial-gradient(ellipse at 50% 0%, hsl(357 80% 50% / 0.25), transparent 60%)" }}
          />
          <span className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-foreground/[0.07]">
            <Clapperboard className="h-8 w-8 text-primary" aria-hidden />
          </span>
          <p className="relative text-xs text-muted-foreground sm:text-sm">{t("storyCreate.frameHint")}</p>
          <span className="relative inline-flex items-center gap-1.5 rounded-full bg-foreground/[0.07] px-3 py-1 text-xs font-semibold">
            <Clock className="h-3.5 w-3.5" aria-hidden />
            {t("storyCreate.lasts")}
          </span>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept={VIDEO_UPLOADS_ENABLED ? "image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" : "image/jpeg,image/png,image/webp"}
          className="hidden"
          onChange={(e) => handleFile(e.target.files)}
          disabled={uploading || !!cropFile}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => handleFile(e.target.files)}
          disabled={uploading || !!cropFile}
        />
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
          <Button type="button" className="w-full whitespace-nowrap" disabled={uploading || !!cropFile} onClick={() => fileRef.current?.click()}>
            <ImageIcon className="h-4 w-4" aria-hidden />
            {uploading ? t("storyCreate.uploading") : t("storyCreate.gallery")}
          </Button>
          <Button type="button" variant="outline" className="w-full whitespace-nowrap" disabled={uploading || !!cropFile} onClick={() => cameraRef.current?.click()}>
            <Camera className="h-4 w-4" aria-hidden />
            {t("storyCreate.camera")}
          </Button>
        </div>
        <p className="text-center text-xs text-muted-foreground">
          {VIDEO_UPLOADS_ENABLED ? t("storyCreate.formats") : t("storyCreate.formatsPhotos")}
        </p>
      </div>
    </>
  );
}
