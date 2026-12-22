-- 05_nombres_productos_sin_nombre.sql
-- Pone nombre (columna descripcion) a 29 productos publicados que no tenian ni marca ni nombre:
-- su tarjeta en el catalogo salia sin titulo. Los nombres salen de su compra (factura_productos)
-- y de la foto del producto; se revisaron uno por uno el 2026-12-20.
--
-- Seguro de repetir: solo llena los que siguen sin nombre. Si alguien ya lo escribio a mano, no se toca.
-- No cambia marca, talla, precio ni nada mas.

BEGIN;

UPDATE productos p
SET descripcion = v.nombre
FROM (VALUES
  ('edb37100-ce08-414a-9d70-956774ba6854'::uuid, '360Black',         'Perry Ellis 360 Black'),
  ('0984222d-7052-40fe-ba8c-18389029bd76'::uuid, '360RedH',          'Perry Ellis 360 Red for Men'),
  ('76e33423-2ed4-4d8c-a63d-a1f7b8c7345e'::uuid, 'Red360',           'Perry Ellis 360 Red for Women'),
  ('464e54d7-bc10-4db8-980e-8f7d4d2811dc'::uuid, 'Amore',            'Vince Camuto Amore'),
  ('4c56c9f0-c89b-42b9-beb2-875a0cdc5b0d'::uuid, 'BritCurious',      'Britney Spears Curious'),
  ('3b3e7eaf-ed4f-4e0e-8ed5-1830ea5e6651'::uuid, 'BSLegend',         'Set Legend body spray 3 piezas'),
  ('e9b56885-849e-4cc6-9521-be92086b1120'::uuid, 'BurTouch',         'Burberry Touch'),
  ('0069f810-e625-4263-b5d0-4fb538b6f44e'::uuid, 'CKBe',             'Calvin Klein CK Be'),
  ('150c1998-89c5-41a3-abaa-72c279ac3ee3'::uuid, 'CKBeEstuche',      'Set Calvin Klein CK Be con desodorante'),
  ('d1bbdb02-4c74-4c4e-8d03-b346d6677ceb'::uuid, 'CKShock',          'Calvin Klein CK One Shock for Her'),
  ('a32feabe-51da-48c1-96d1-ec9d53b6ece9'::uuid, 'Coach',            'Coach New York'),
  ('7636ad8c-2291-4584-8157-0c1b356d89b5'::uuid, 'DKNY24/7',         'DKNY 24/7'),
  ('fe319a6d-d41f-4470-aa05-8a770b5905e9'::uuid, 'DrakarNoir',       'Guy Laroche Drakkar Noir'),
  ('7d0c8b1e-4b67-4c89-9cb9-e40029fd4219'::uuid, 'EterDama',         'Calvin Klein Eternity Moment'),
  ('f0c981c0-30a6-4c8b-ae6c-c9434c675f44'::uuid, 'GuessAfterShave',  'Guess Seductive Homme After Shave'),
  ('9cd5e8be-22ba-41c0-9bc2-adf7e6936d15'::uuid, 'GuessSeductive',   'Guess Seductive Homme'),
  ('3089f316-2750-45c3-a4eb-54884fd916d0'::uuid, 'GuessTabaco',      'Guess Originals Tobacco & Amberwood'),
  ('586689f6-7069-4e6a-8284-398d233a44f5'::uuid, 'HollRush',         'Hollister Canyon Rush'),
  ('32ffcb7e-ab39-49b3-a294-3d467231d7f4'::uuid, 'LacostePink',      'Lacoste Touch of Pink'),
  ('044592b8-e1f3-4556-ab23-b9d774424235'::uuid, 'OscarDLRenta',     'Oscar de la Renta Esprit d''Oscar'),
  ('2105f6cb-9b6e-41c0-abaa-c2a4f2c30db6'::uuid, 'ParisHilRoseRush', 'Paris Hilton Rosé Rush'),
  ('a075d834-e271-40a8-8cdc-c28016dea290'::uuid, 'PoloClubAqua',     'Beverly Hills Polo Club Aqua'),
  ('6b176b7f-4b00-4156-a2ab-4f654ddabe00'::uuid, 'PoloClubOud',      'Beverly Hills Polo Club Amber Oud'),
  ('9817fc98-98fc-42c7-bdde-6b57dcf23f47'::uuid, 'Signorina',        'Salvatore Ferragamo Signorina'),
  ('532aa9d5-2b82-4423-a649-bf4d3e5ee6b3'::uuid, 'TommyGirl',        'Tommy Hilfiger Tommy Girl'),
  ('ec6238d7-a255-4695-af5a-eea22061f2a0'::uuid, 'VersaceDreamer',   'Versace The Dreamer'),
  ('2b7398fa-12b2-4eb0-a632-6c71b6dd88b7'::uuid, 'VersageHomme',     'Versace L''Homme'),
  ('33b7bf40-676f-4ac3-9e62-96d25fe0378f'::uuid, 'VSLotus',          'Set Victoria''s Secret Lush Starfruit Lotus, mist y crema'),
  ('99aa80de-8940-4bbf-aa2d-ba143d0e6e75'::uuid, 'P91672',           'Botas Caterpillar')
) AS v(id, codigo, nombre)
WHERE p.id = v.id
  AND p.codigo = v.codigo                      -- doble seguro: el id y el codigo deben coincidir
  AND coalesce(trim(p.descripcion), '') = '';  -- solo los que siguen sin nombre

-- Debe decir UPDATE 29 (o menos, si alguno ya se corrigio a mano)

COMMIT;

-- Verificacion: debe dar 0
SELECT count(*) AS publicados_sin_nombre
FROM productos
WHERE disponible AND coalesce(trim(marca), '') = '' AND coalesce(trim(descripcion), '') = '';
