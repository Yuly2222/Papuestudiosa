# Papuestudiosa Academy

Web estática para estudiar tus apuntes: búsqueda por contenido, consultor tipo chat, flashcards y quizzes generados automáticamente. Sin servidor, sin APIs de pago.

## Cómo funciona
- **Subir**: PDF, Word (.docx), TXT o MD. Se extrae el texto en el navegador (pdf.js / mammoth) y solo se guarda el texto, mucho más ligero que el archivo.
- **Buscar / Consultor**: índice de texto completo (MiniSearch) que ignora tildes, plurales y pequeñas erratas.
- **Flashcards**: salen de definiciones (`X es…`, `X: …`), títulos y frases clave. Repaso espaciado (Leitner).
- **Quizzes**: opción múltiple a partir de esas tarjetas.

## Publicar gratis (GitHub Pages)
1. Settings → Pages → Branch `main` / root.
2. Sube apuntes en la web → **Exportar apuntes.json** → reemplaza `data/apuntes.json` y haz commit.
   Así se ven en cualquier dispositivo. Lo que no exportes queda solo en ese navegador.

## Probar en local
```
npx http-server -p 8080
```

Límites: los PDF escaneados (imágenes) no tienen texto; pásalos antes por un OCR. Los `.doc` antiguos, guárdalos como `.docx`.
