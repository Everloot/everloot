import Link from "@/components/Link";
import GameIcon from "@/components/game/GameIcon";

export default function ProfessionItemLink({ id, name, icon, count }: {
  id: number;
  name: string;
  icon?: string;
  count?: number;
}) {
  return <Link prefetch={false} href={`/database/items/${id}`} data-item-preview={icon ? name : undefined}
    className="underline decoration-edge underline-offset-4 hover:decoration-fg">
    {icon && <GameIcon src={icon} size={20} className="mr-1.5" />}
    {count !== undefined && `${count} × `}{name}
  </Link>;
}
