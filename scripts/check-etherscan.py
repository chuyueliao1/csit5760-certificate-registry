"""Read-only public page retrieval; never accepts or bypasses a browser challenge."""
from pathlib import Path
from html.parser import HTMLParser
from datetime import datetime,timezone
import requests,json,re,hashlib
root=Path(__file__).resolve().parents[1]
deployment=json.loads((root/'deployment/sepolia.json').read_text())
url=deployment['explorerUrl'].split('#')[0]
response=requests.get(url,timeout=30)
class Visible(HTMLParser):
    def __init__(self):super().__init__();self.ignore=0;self.items=[]
    def handle_starttag(self,tag,attrs):
        if tag in ['script','style']:self.ignore+=1
    def handle_endtag(self,tag):
        if tag in ['script','style']:self.ignore=max(0,self.ignore-1)
    def handle_data(self,data):
        if not self.ignore and data.strip():self.items.append(data.strip())
parser=Visible();parser.feed(response.text)
visible='\n'.join(parser.items)
record={'retrievedAt':datetime.now(timezone.utc).isoformat(),'url':url+'#code','httpStatus':response.status_code,
    'pageSha256':hashlib.sha256(response.content).hexdigest(),'hasVerifiedPhrase':bool(re.search(r'Contract Source Code Verified',visible,re.I)),
    'hasExactMatchPhrase':'Exact Match' in visible,'hasExpectedCompiler':'0.8.28+commit.7893614a' in visible}
(root/'deployment/etherscan-page-check.json').write_text(json.dumps(record,indent=2)+'\n')
if response.status_code==200:
    (root/'deployment/etherscan-code-page.html').write_bytes(response.content)
    (root/'deployment/etherscan-code-page.txt').write_text(visible,encoding='utf-8')
print(json.dumps(record,indent=2))
for term in ['Contract Source Code Verified','Exact Match','Compiler Version','Optimization Enabled','Contract Name','Verify and Publish']:
    position=visible.lower().find(term.lower())
    if position>=0:print(term+': '+visible[max(0,position-100):position+300].replace('\n',' | '))
