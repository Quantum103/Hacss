import { Link } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';

export function LoginPage() {
  return (
    <section className="container flex min-h-[65vh] items-center justify-center py-12">
      <Card className="w-full max-w-md border-border/70 shadow-soft">
        <CardHeader>
          <Badge variant="secondary" className="w-fit">Аккаунт CAMPUS</Badge>
          <CardTitle className="text-2xl">Вход</CardTitle>
          <p className="text-sm leading-6 text-muted-foreground">
            Страница подготовлена. Форма входа и серверная авторизация будут реализованы отдельной задачей.
          </p>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Пока можно вернуться на <Link className="font-medium text-primary underline-offset-4 hover:underline" to="/">главную страницу</Link>.
        </CardContent>
      </Card>
    </section>
  );
}
