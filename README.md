# Papuestudiosa Academy

Web estática para estudiar tus apuntes: búsqueda por contenido, consultor tipo chat, flashcards y quizzes generados automáticamente. Sin servidor, sin APIs de pago.

## Cómo funciona
- **Subir**: PDF, Word (.docx), TXT o MD. Se extrae el texto en el navegador (pdf.js / mammoth) y solo se guarda el texto, mucho más ligero que el archivo.
- **Buscar / Consultor**: índice de texto completo (MiniSearch) que ignora tildes, plurales y pequeñas erratas.
- **Flashcards**: salen de definiciones (`X es…`, `X: …`), títulos y frases clave. Repaso espaciado (Leitner).
- **Quizzes**: opción múltiple a partir de esas tarjetas.

## Cuentas y sincronización privada
Opcional y gratis con Supabase: tus apuntes y tu progreso quedan en una cuenta privada y se sincronizan entre dispositivos (también funciona sin conexión). Pasos en [SINCRONIZACION.md](SINCRONIZACION.md).

## Publicar gratis (Vercel o GitHub Pages)
En Vercel: importa el repositorio, Framework «Other», Deploy. Sin compilación.

Apuntes públicos (opcional, sin cuenta):
1. Settings → Pages → Branch `main` / root.
2. Sube apuntes en la web → **Exportar apuntes.json** → reemplaza `data/apuntes.json` y haz commit.
   Así se ven en cualquier dispositivo. Lo que no exportes queda solo en ese navegador.

## Probar en local
```
npx http-server -p 8080
```

Límites: los PDF escaneados (imágenes) no tienen texto; pásalos antes por un OCR. Los `.doc` antiguos, guárdalos como `.docx`.
