export function Loading() {
  return <p role="status">Đang tải…</p>;
}

export function ErrorMessage({ children }) {
  return (
    <p role="alert" className="error">
      {children}
    </p>
  );
}
