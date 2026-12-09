import { Link } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';

export function RegisterPage() {
  return (
    <section className="container flex min-h-[65vh] items-center justify-center py-12">
      <Card className="w-full max-w-md border-border/70 shadow-soft">
        <CardHeader>
          <Badge variant="secondary" className="w-fit">Новый участник</Badge>
          <CardTitle className="text-2xl">Регистрация</CardTitle>
          <p className="text-sm leading-6 text-muted-foreground">
            Страница подготовлена. Регистрационная форма и её интеграция с Backend появятся в отдельной задаче.
          </p>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Уже есть аккаунт? <Link className="font-medium text-primary underline-offset-4 hover:underline" to="/login">Войти</Link>.
        </CardContent>
      </Card>
    </section>
  );
}
