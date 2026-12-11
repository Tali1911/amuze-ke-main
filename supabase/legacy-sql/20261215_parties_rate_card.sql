-- Birthday Parties: Amuse Celebrations Rate Card (December 2026).
-- Run once. Updates only the saved Parties page: package rates, the extras list (all priced on request),
-- the gate-fee note and the sentences that quote prices or forest entry. Pictures, cards, form text,
-- venue settings and every other edit are kept. Bookings are not touched.
do $do$
declare
  target uuid;
  matches int;
  cfg jsonb;
  new_rates jsonb := $j${"little-explorers":[1200,1200,1200],"pick-and-play":[1000,1000,1000],"amuse-party":[1700,1500,1300],"ultimate-celebration":[2300,2100,1900]}$j$::jsonb;
  fact_answers jsonb := $j${"Lowest price?":"KES 1,000 per child (Pick & Play); Little Explorers for 2 and under is KES 1,200 per child","What is included?":"Facilitation, all activity equipment and safety supervision; forest entry in every package except Pick & Play"}$j$::jsonb;
  faq_answers jsonb := $j${"How much does a birthday party cost?":"Packages are priced per child and start at KES 1,000 (about US$8). Pick & Play is KES 1,000 per child and Little Explorers (2 and under) is KES 1,200. The Amuse Party is KES 1,300–1,700 and the Ultimate Celebration is KES 1,900–2,300, depending on how many children come.","What is included in the price?":"Facilitation, all activity equipment and safety supervision. Forest entry is included in every package except Pick & Play, where it is paid at the gate. Every forest booking includes at least one nature-based activity."}$j$::jsonb;
begin
  select count(*) into matches from content_items
   where slug = 'parties-page' and content_type = 'experience_page' and metadata->'pageConfig' ? 'pricing';
  if matches <> 1 then
    raise exception 'Expected exactly one saved Parties page with prices, found %. Nothing was changed.', matches;
  end if;
  select id, metadata->'pageConfig' into target, cfg from content_items
   where slug = 'parties-page' and content_type = 'experience_page' and metadata->'pageConfig' ? 'pricing';

  -- Package rates by key; names, descriptions and the entry tick box stay as saved.
  cfg := jsonb_set(cfg, '{pricing,packages}', (
    select jsonb_agg(case when new_rates ? (pk->>'key') then jsonb_set(pk, '{rates}', new_rates->(pk->>'key')) else pk end order by ord)
      from jsonb_array_elements(cfg->'pricing'->'packages') with ordinality as t(pk, ord)));
  cfg := jsonb_set(cfg, '{pricing,extras}', $j$[{"key":"pinata","label":"Piñata","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"clown","label":"Clown","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"face-painting","label":"Face painting","price":null,"per":"child","needsArchery":false,"needsSound":false},{"key":"balloon-art","label":"Balloon art","price":null,"per":"child","needsArchery":false,"needsSound":false},{"key":"photo-booth","label":"Photo booth","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"bouncy-castle","label":"Bouncy castle","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"dj-sound","label":"DJ & sound system","price":null,"per":"party","needsArchery":false,"needsSound":true},{"key":"puppet-show","label":"Puppet show","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"mascot","label":"Mascot appearance","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"decor","label":"Birthday cake styling & décor","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"photography","label":"Photography","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"party-favours","label":"Party favours","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"catering","label":"Catering & cupcakes","price":null,"per":"party","needsArchery":false,"needsSound":false},{"key":"archery","label":"Archery","price":null,"per":"party","needsArchery":true,"needsSound":false}]$j$::jsonb);
  cfg := jsonb_set(cfg, '{pricing,gateFeeNote}', to_jsonb($t$This payment does not include forest gate fees, which are paid at the gate.$t$::text));

  if jsonb_typeof(cfg->'content') = 'object' then
    cfg := jsonb_set(cfg, '{content,quickAnswer}', to_jsonb($t$Amuse runs facilitator-led outdoor birthday parties in Nairobi, in Karura Forest or at the family's home or garden, for children aged 2 and under up to 16+. Packages are priced per child and start at KES 1,000 (about US$8): Pick & Play (any 2 activities, KES 1,000), Little Explorers for 2 and under (KES 1,200), the Amuse Party (up to 5 activities, KES 1,300–1,700) and the Ultimate Celebration (KES 1,900–2,300). Rates include facilitation, equipment and safety supervision. Forest entry is included in every package except Pick & Play.$t$::text));
    cfg := jsonb_set(cfg, '{content,packagesNote}', to_jsonb($t$Prices are per child and depend on how many children come. Rates include facilitation, equipment and safety supervision. Forest entry is included in every package except Pick & Play: for Pick & Play at Karura or Ngong Road Forest Sanctuary, entry is paid at the gate. Whatever the package, every forest booking includes at least one nature-based activity, such as a nature walk or bushcraft.$t$::text));
    cfg := jsonb_set(cfg, '{content,extrasNote}', to_jsonb($t$Extras are delivered by our vetted partners and coordinated by Amuse on the day: one plan, one point of contact. Each one is quoted with your party, paid on top of the package price, and best booked early, as partner diaries fill fast.$t$::text));
    cfg := jsonb_set(cfg, '{content,included}', $j$["Facilitation by our team","All activity equipment","Safety supervision","Forest entry in every package except Pick & Play","At least one nature-based activity, such as a nature walk or bushcraft, with every forest booking"]$j$::jsonb);
    if jsonb_typeof(cfg->'content'->'quickFacts') = 'array' then
      cfg := jsonb_set(cfg, '{content,quickFacts}', (
        select coalesce(jsonb_agg(case when fact_answers ? (f->>'question') then jsonb_set(f, '{answer}', fact_answers->(f->>'question')) else f end order by ord), '[]'::jsonb)
          from jsonb_array_elements(cfg->'content'->'quickFacts') with ordinality as t(f, ord)));
    end if;
    if jsonb_typeof(cfg->'content'->'faqs') = 'array' then
      cfg := jsonb_set(cfg, '{content,faqs}', (
        select coalesce(jsonb_agg(case when faq_answers ? (f->>'question') then jsonb_set(f, '{answer}', faq_answers->(f->>'question')) else f end order by ord), '[]'::jsonb)
          from jsonb_array_elements(cfg->'content'->'faqs') with ordinality as t(f, ord)));
    end if;
  end if;

  update content_items
     set metadata = jsonb_set(metadata, '{pageConfig}', cfg), updated_at = now()
   where id = target;
end
$do$;
