export default function DeliveryWarning({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return (
    <div
      role="status"
      className="my-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
    >
      <strong className="block font-bold">
        Diffusion automatique bloquée dans Office
      </strong>
      <p className="mt-1 leading-6">{reason}</p>
    </div>
  );
}
