export function Tag({ rotulo }: { rotulo: string }) {
  return (
    <span className="tag">
      <i className="led" />
      {rotulo}
    </span>
  );
}
