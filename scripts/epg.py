"""Genera epg.json: programación de las próximas horas para los canales de TDTChannels.
Uso: python3 epg.py guiatv.xml TELEVISION.md salida.json"""
import sys, re, json, time, html
from datetime import datetime, timezone
import xml.etree.ElementTree as ET

xml_path, md_path, out_path = sys.argv[1:4]

def norm(s):
    s = html.unescape(s).lower().strip()
    s = re.sub(r'\.tv$', '', s)
    s = re.sub(r'\b(hd|fhd|uhd|sd|720|1080)\b', '', s)
    return re.sub(r'[^a-z0-9ñáéíóúü]+', '', s)

# Canales de TDTChannels con su EPG ID y nombre
canales = []
for linea in open(md_path, encoding='utf-8'):
    if not linea.startswith('|') or linea.startswith('| -') or linea.startswith('| Canal'):
        continue
    c = [x.strip() for x in linea.strip().split('|')]
    if len(c) < 7:
        continue
    canales.append((c[1], c[5]))

def ts(s):
    s = s.strip()
    dt = datetime.strptime(s[:14], '%Y%m%d%H%M%S')
    off = s[14:].strip() or '+0000'
    sg = -1 if off[0] == '-' else 1
    mins = int(off[1:3]) * 60 + int(off[3:5])
    return int(dt.replace(tzinfo=timezone.utc).timestamp()) - sg * mins * 60

ahora = time.time()
desde, hasta = ahora - 3 * 3600, ahora + 30 * 3600

alias = {}      # nombre normalizado -> id dobleM
progs = {}
for ev, el in ET.iterparse(xml_path, events=('end',)):
    if el.tag == 'channel':
        cid = el.get('id')
        for dn in el.findall('display-name'):
            if dn.text:
                alias.setdefault(dn.text.strip().lower(), cid)
                alias.setdefault(norm(dn.text), cid)
                alias.setdefault(re.sub(r'tv$', '', norm(dn.text)), cid)
        alias.setdefault(norm(cid), cid)
        alias.setdefault(re.sub(r'tv$', '', norm(cid)), cid)
        el.clear()
    elif el.tag == 'programme':
        try:
            ini, fin = ts(el.get('start')), ts(el.get('stop'))
        except Exception:
            el.clear(); continue
        if fin > desde and ini < hasta:
            t = el.findtext('title') or ''
            progs.setdefault(el.get('channel'), []).append([ini, fin, t.strip()[:90]])
        el.clear()

salida, sin = {}, []
for nombre, epg in canales:
    cid = None
    candidatos = []
    if epg and epg != '-':
        candidatos += [epg, re.sub(r'\.TV$', '', epg, flags=re.I).replace('_', ' ')]
    candidatos += [nombre, re.sub(r'\s*\(.*?\)', '', nombre)] + re.findall(r'\((.*?)\)', nombre)
    for cand in candidatos:
        for clave in (cand.lower(), norm(cand), re.sub(r'tv$', '', norm(cand))):
            if clave and clave in alias and alias[clave] in progs:
                cid = alias[clave]; break
        if cid: break
    if cid and cid in progs:
        salida[nombre] = sorted(progs[cid])
    else:
        sin.append(nombre)

json.dump({'t': int(ahora), 'c': salida}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(f'Canales con programación: {len(salida)} de {len(canales)}')
