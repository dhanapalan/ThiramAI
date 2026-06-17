"use client";

import { useState } from "react";
import { api } from "@/lib/api";

interface BulkUploadModalProps {
  jobId: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function BulkUploadModal({ jobId, onClose, onSuccess }: BulkUploadModalProps) {
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [zipFile, setZipFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ success: number; failed: number; errors: string[] } | null>(null);

  const handleDownloadTemplate = () => {
    const csvContent = "firstName,lastName,email,phone,resumeFilename\nJohn,Doe,john@example.com,1234567890,john_resume.pdf";
    const blob = new Blob([csvContent], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "candidate_bulk_template.csv";
    a.click();
  };

  const handleUpload = async () => {
    if (!csvFile || !zipFile) {
      setError("Please select both CSV and ZIP files");
      return;
    }

    setIsUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("jobId", jobId);
      formData.append("csv", csvFile);
      formData.append("resumes", zipFile);

      const res = await api.post("/candidates/bulk", formData);
      setResult(res as any);
      if ((res as any).success > 0) {
        onSuccess();
      }
    } catch (err: any) {
      setError(err.response?.data?.error || "Bulk upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900">Bulk Candidate Upload</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            ✕
          </button>
        </div>

        {!result ? (
          <div className="space-y-6">
            <div className="rounded-lg bg-blue-50 p-4 text-sm text-blue-700">
              <p className="font-semibold mb-1">Instructions:</p>
              <ol className="list-decimal ml-4 space-y-1">
                <li>Download the CSV template below.</li>
                <li>Fill in candidate details (email is mandatory).</li>
                <li>Ensure `resumeFilename` matches the file name inside your ZIP.</li>
                <li>Upload both the CSV and the ZIP file.</li>
              </ol>
              <button 
                onClick={handleDownloadTemplate}
                className="mt-3 text-xs font-bold underline uppercase tracking-tight"
              >
                Download CSV Template
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Upload CSV Data</label>
                <input
                  type="file"
                  accept=".csv"
                  onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                  className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Upload Resumes (ZIP)</label>
                <input
                  type="file"
                  accept=".zip"
                  onChange={(e) => setZipFile(e.target.files?.[0] || null)}
                  className="w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100"
                />
              </div>
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex gap-3 pt-4">
              <button
                onClick={onClose}
                className="flex-1 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                onClick={handleUpload}
                disabled={isUploading || !csvFile || !zipFile}
                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-indigo-700 disabled:opacity-50"
              >
                {isUploading ? "Uploading..." : "Start Import"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-green-600 mb-4">
                ✓
              </div>
              <h3 className="text-lg font-bold text-gray-900">Import Complete</h3>
              <p className="text-sm text-gray-500 mt-1">Processed {result.total} records</p>
            </div>

            <div className="grid grid-cols-2 gap-4 py-4">
              <div className="rounded-xl bg-green-50 p-4 text-center">
                <span className="block text-2xl font-bold text-green-700">{result.success}</span>
                <span className="text-xs text-green-600 uppercase font-semibold">Success</span>
              </div>
              <div className="rounded-xl bg-red-50 p-4 text-center">
                <span className="block text-2xl font-bold text-red-700">{result.failed}</span>
                <span className="text-xs text-red-600 uppercase font-semibold">Failed</span>
              </div>
            </div>

            {result.errors.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-red-100 bg-red-50 p-3">
                <p className="text-xs font-bold text-red-700 mb-2 underline">Errors:</p>
                <ul className="space-y-1">
                  {result.errors.map((err, i) => (
                    <li key={i} className="text-[10px] text-red-600 leading-tight">• {err}</li>
                  ))}
                </ul>
              </div>
            )}

            <button
              onClick={onClose}
              className="w-full rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
