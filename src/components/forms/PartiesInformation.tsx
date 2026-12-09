import { PartiesPageConfig } from '@/hooks/usePartiesPageConfig';
import DynamicMedia from '@/components/content/DynamicMedia';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Link } from 'react-router-dom';
import { CheckCircle, TreePine, Home, Moon } from 'lucide-react';
import birthday from '@/assets/birthday.jpg';
import adventure from '@/assets/adventure.jpg';
import camping from '@/assets/camping.jpg';
import { formatKes, partyUsd } from '@/utils/parties';
const icons = [TreePine, Home, Moon];
const images = [adventure, birthday, camping];
const alts = ['Kids on an obstacle course at an Amuse birthday party', 'Birthday cake on a picnic table in the forest', 'Overnight camping with Amuse'];
export default function PartiesInformation({ config, onChooseOption }: { config: PartiesPageConfig; onChooseOption: (i: number) => void }) {
  const c = config.content;
  const p = config.pricing;
  const lines = (items: string[]) => <ul className="space-y-2 text-muted-foreground">{items.filter(Boolean).map((item, i) => <li key={i} className="flex items-start gap-2"><CheckCircle className="w-5 h-5 text-primary shrink-0 mt-0.5" />{item}</li>)}</ul>;
  return <div className="space-y-8 min-w-0">
    <div className="relative h-80 rounded-2xl overflow-hidden"><DynamicMedia mediaType={config.mediaType} mediaUrl={config.featuredMediaUrl || birthday} thumbnailUrl={config.videoThumbnail} fallbackImage={birthday} altText={c.imageAlt} className="w-full h-full object-cover" /></div>
    <section><h2 className="text-xl font-bold text-primary mb-4">Quick facts</h2><dl className="space-y-3">{c.quickFacts.map((f, i) => <div key={i}><dt className="font-semibold">{f.question}</dt><dd className="text-muted-foreground">{f.answer}</dd></div>)}</dl></section>
    <section><h2 className="text-xl font-bold text-primary mb-4">Choose by age</h2><div className="space-y-3">{c.ageBands.map((b, i) => <div key={i}><h3 className="font-semibold">{b.title}</h3><p className="text-muted-foreground">{b.text}</p></div>)}</div></section>
    <section><h2 className="text-xl font-bold text-primary mb-4">Packages and prices</h2><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Package</TableHead><TableHead>Up to {p.tierLimits[0]}</TableHead><TableHead>{p.tierLimits[0] + 1}–{p.tierLimits[1]}</TableHead><TableHead>{p.tierLimits[1] + 1}+</TableHead></TableRow></TableHeader><TableBody>{p.packages.map((pkg) => <TableRow key={pkg.key}><TableCell className="font-medium">{pkg.label}{pkg.teenLabel !== pkg.label && <p className="text-xs text-muted-foreground">{pkg.teenLabel} for 16+</p>}<p className="text-xs text-muted-foreground">{pkg.description}</p></TableCell>{pkg.rates.map((r, i) => <TableCell key={i} className="whitespace-nowrap">{formatKes(r)}<p className="text-xs text-muted-foreground">~US${partyUsd(r, p)}</p></TableCell>)}</TableRow>)}</TableBody></Table></div><p className="text-sm text-muted-foreground mt-3">{c.packagesNote}</p><p className="text-xs text-muted-foreground">Per child. US$ guide at KES {p.usdRate} = US$1.</p></section>
    <section><h2 className="text-xl font-bold text-primary mb-4">What's included</h2>{lines(c.included)}{c.parentsBring.filter(Boolean).length > 0 && <><h3 className="font-semibold mt-6 mb-3">What parents bring</h3>{lines(c.parentsBring)}</>}</section>
    <section><h2 className="text-xl font-bold text-primary mb-4">Make it extra special</h2><Table><TableBody>{p.extras.map((e) => <TableRow key={e.key}><TableCell>{e.label}{e.needsArchery ? ' (Ngong only)' : ''}</TableCell><TableCell>{e.price === null ? 'On request' : `${formatKes(e.price)} per ${e.per}`}</TableCell></TableRow>)}</TableBody></Table><p className="text-sm text-muted-foreground mt-3">{c.extrasNote}</p></section>
    <section><h2 className="text-xl font-bold text-primary mb-4">Where we host</h2><p className="text-muted-foreground mb-4">{c.hostIntro}</p><div className="space-y-4">{config.partyOptions.map((o, i) => { const Icon = icons[i] || TreePine; return <Card key={o.id} className="hover:shadow-lg transition-all hover:border-primary/50 overflow-hidden"><div className="flex gap-4 p-4"><div className="w-24 h-24 rounded-lg overflow-hidden shrink-0"><img src={images[i] || birthday} alt={alts[i] || o.title} className="w-full h-full object-cover" /></div><div className="flex-1 min-w-0"><div className="flex items-center gap-2 mb-2"><Icon className="w-5 h-5 text-primary shrink-0" /><h3 className="font-bold">{o.title}</h3></div><p className="text-sm text-muted-foreground mb-2">{o.shortDescription}</p><Button variant="link" className="p-0 h-auto text-primary text-sm" onClick={() => onChooseOption(i)}>Learn More →</Button></div></div></Card>; })}</div><div className="mt-4">{lines(c.hostRules)}</div></section>
    <section><h2 className="text-xl font-bold text-primary mb-4">How to book</h2><ol className="list-decimal pl-5 space-y-2 text-muted-foreground">{c.howToBook.map((s, i) => <li key={i}>{s}</li>)}</ol><p className="text-sm text-muted-foreground mt-3">{c.paymentNote}</p></section>
    <section><h2 className="text-xl font-bold text-primary mb-4">Cancellation terms</h2>{lines(c.cancellation)}</section>
    {c.faqs.length > 0 && <section><h2 className="text-xl font-bold text-primary mb-4">Questions parents ask</h2><Accordion type="single" collapsible>{c.faqs.map((f, i) => <AccordionItem value={String(i)} key={i}><AccordionTrigger className="text-left">{f.question}</AccordionTrigger><AccordionContent>{f.answer}</AccordionContent></AccordionItem>)}</Accordion></section>}
    <nav className="flex flex-wrap gap-4 text-sm text-primary"><Link to="/group-activities/weekend-tamasha">Weekend Tamasha</Link><Link to="/camps">Holiday camps</Link><Link to="/group-activities/team-building">Team Building</Link></nav>
  </div>;
}
