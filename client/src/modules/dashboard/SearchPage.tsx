import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/common/Primitives';

type Results={data:{applications:Array<{appId:string;name:string;category:string;status:string}>}};
export function SearchPage(){const [params]=useSearchParams();const q=params.get('q')||'';const result=useQuery({queryKey:['search',q],queryFn:()=>api<Results>(`/search?q=${encodeURIComponent(q)}`),enabled:q.length>0});return <div className="page-stack"><PageHeader eyebrow="GLOBAL SEARCH" title="Search results" description={`Results for “${q}” in registered applications.`}/>{result.isLoading?<LoadingState/>:result.isError?<ErrorState detail={result.error.message}/>:<Card><div className="section-heading"><h2>Applications</h2><Search size={16}/></div>{result.data?.data.applications.length?result.data.data.applications.map((app)=><Link key={app.appId} className="search-result" to={app.appId==='arrows'?'/arrows/overview':`/applications/${app.appId}`}><div><b>{app.name}</b><span>{app.appId} · {app.category} · {app.status}</span></div><ArrowUpRight size={15}/></Link>):<EmptyState title="No matching applications" detail="Try a product name or application ID."/>}</Card>}</div>}
