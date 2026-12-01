/** Plain-text hospital notice shared by the existing branded print templates. */
export function hospitalPrintFooter(clinic:{financialConfig?:unknown}|null|undefined){
 const config=clinic?.financialConfig;if(!config||typeof config!=='object'||Array.isArray(config))return '';
 const value=(config as Record<string,unknown>).printFooter;return typeof value==='string'?value.slice(0,500):'';
}
