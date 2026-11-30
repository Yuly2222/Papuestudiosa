# Activar cuentas y sincronización (gratis, ~10 minutos)

Con esto tus apuntes quedan en una cuenta privada y se ven igual en el ordenador y en el móvil.
Nadie más puede leerlos: cada usuaria solo accede a sus propias filas.

## 1. Crear el proyecto en Supabase
1. Entra en <https://supabase.com> → **Start your project** → crea una cuenta (puedes usar GitHub).
2. **New project**: ponle nombre (p. ej. `papuestudiosa`), una contraseña de base de datos (guárdala) y la región más cercana. Plan **Free**.

## 2. Crear las tablas
1. En el proyecto: **SQL Editor** → **New query**.
2. Pega el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.

## 3. Conectar la web
1. **Project Settings → API**: copia la **Project URL** y la clave **anon public**.
2. Pégalas en [`config.js`](config.js):
   ```js
   window.PP_CONFIG = {
     supabaseUrl: 'https://xxxx.supabase.co',
     supabaseKey: 'eyJ...',
   };
   ```
   La clave *anon* está pensada para ir en la web; lo que protege los datos son las reglas del paso 2.
   **Nunca** pongas la clave `service_role`.

## 4. Direcciones permitidas (para los correos de confirmación y de cambiar contraseña)
**Authentication → URL Configuration**:
- **Site URL**: la dirección de tu web (p. ej. `https://papuestudiosa.vercel.app`).
- **Redirect URLs**: añade esa misma y `http://localhost:8080` para probar en local.

## 5. Crear tu cuenta y cerrar el registro
1. Abre la web → **☁ Inicia sesión** (abajo a la izquierda) → **Crear cuenta** → confirma el correo.
2. Al entrar, los apuntes que ya tenías en ese navegador se suben solos.
3. Para que nadie más pueda registrarse y gastar tu espacio: **Authentication → Sign In / Providers → Email** → desactiva **Allow new users to sign up**.

## Bueno saber
- **Límites del plan gratis**: 500 MB de base de datos. Como solo se guarda texto, caben miles de apuntes.
- **Pausa por inactividad**: si el proyecto pasa ~1 semana sin uso, Supabase lo pausa. Se reactiva desde el panel con un clic y no se pierde nada. Mientras tanto la web sigue funcionando con la copia del navegador.
- **Sin conexión**: puedes seguir estudiando y subiendo; se sincroniza solo al volver la conexión.
- **Cerrar sesión** borra la copia de ese navegador (los apuntes siguen en tu cuenta). Útil en ordenadores prestados.
- Los apuntes de `data/apuntes.json` son **públicos** (los ve cualquiera). Lo privado, súbelo con la sesión iniciada.
