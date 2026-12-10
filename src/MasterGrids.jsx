import React from 'react';
import {Plus,Trash2} from 'lucide-react';
import {masters} from './master-data';

export function BankDetailsGrid({field, accounts = [], onChange}) {
  const emptyAccount = Object.fromEntries(field.fields.map(column => [
    column.key, column.type === 'checkbox' ? false : '',
  ]));

  function updateAccount(index, column, value) {
    onChange(accounts.map((account, position) => {
      if (position === index) return {...account, [column.key]: value};
      if (column.key === 'isDefault' && value) return {...account, isDefault: false};
      return account;
    }));
  }

  return <div className="admin-bank-grid admin-wide">
    <div className="admin-table-scroll">
      <table className="admin-table" aria-label={field.label}>
        <thead><tr>
          {field.fields.map(column => <th scope="col" key={column.key}>{column.label}</th>)}
          <th scope="col">Actions</th>
        </tr></thead>
        <tbody>
          {accounts.map((account, index) => <tr key={index}>
            {field.fields.map(column => <td key={column.key}>
              {column.type === 'checkbox'
                ? <input type="checkbox" aria-label={column.label + ', account ' + (index + 1)}
                    checked={account[column.key]}
                    onChange={event => updateAccount(index, column, event.target.checked)}/>
                : <input type="text" aria-label={column.label + ', account ' + (index + 1)}
                    required={!column.optional} value={account[column.key] ?? ''}
                    onChange={event => updateAccount(index, column, event.target.value)}/>}
            </td>)}
            <td><button type="button" className="icon" aria-label={'Remove bank account ' + (index + 1)}
              onClick={() => onChange(accounts.filter((_, position) => position !== index))}><Trash2 size={15}/></button></td>
          </tr>)}
          {!accounts.length && <tr><td className="admin-empty" colSpan={field.fields.length + 1}>No bank accounts added.</td></tr>}
        </tbody>
      </table>
    </div>
    <button type="button" className="outline" onClick={() => onChange([...accounts, emptyAccount])}>
      <Plus size={15}/> Add bank account
    </button>
  </div>;
}

function BulkPermissionCheckbox({label, selected, total, onChange}) {
  const checked = total > 0 && selected === total;
  const mixed = selected > 0 && !checked;
  return <input type="checkbox" aria-label={label} aria-checked={mixed ? 'mixed' : checked}
    checked={checked} disabled={!total}
    ref={input => { if (input) input.indeterminate = mixed; }}
    onChange={event => onChange(event.target.checked)}/>;
}

export function RolePermissions({records, draft, onToggle, onBulkChange}) {
  const operations = masters.roles.fields.filter(field => field.source === 'menus');
  const moduleNames = new Map(records.modules.map(module => [module.id, module.name]));
  const menus = [...records.menus].sort((left, right) =>
    (moduleNames.get(left.moduleId) ?? '').localeCompare(moduleNames.get(right.moduleId) ?? '') ||
      Number(left.sortOrder) - Number(right.sortOrder) ||
      left.name.localeCompare(right.name),
  );

  const menuIds = menus.map(menu => menu.id);
  const selectedByOperation = new Map(operations.map(({key}) => [key, new Set(draft[key] ?? [])]));
  const counts = new Map(operations.map(({key}) => [
    key, menuIds.filter(id => selectedByOperation.get(key).has(id)).length,
  ]));
  const selected = [...counts.values()].reduce((sum, count) => sum + count, 0);

  return <div className="admin-permission-grid admin-table-scroll">
    <table className="admin-table">
      <caption>
        <span className="admin-permission-caption">
          <span>Menu permissions</span>
          <label>
            <BulkPermissionCheckbox label="Select all permissions" selected={selected}
              total={menuIds.length * operations.length}
              onChange={checked => onBulkChange(operations.map(({key}) => key), checked ? menuIds : [])}/>
            Select all permissions
          </label>
        </span>
      </caption>
      <thead><tr>
        <th scope="col">Menu label</th>
        <th scope="col">Module</th>
        {operations.map(operation => <th key={operation.key} scope="col">
          <label className="admin-permission-operation">
            {operation.label}
            <BulkPermissionCheckbox label={'Select all ' + operation.label + ' permissions'}
              selected={counts.get(operation.key)} total={menuIds.length}
              onChange={checked => onBulkChange([operation.key], checked ? menuIds : [])}/>
          </label>
        </th>)}
      </tr></thead>
      <tbody>
        {menus.map(menu => <tr key={menu.id}>
          <th scope="row">{menu.name}</th>
          <td>{moduleNames.get(menu.moduleId) ?? '?'}</td>
          {operations.map(operation => <td key={operation.key}>
            <input type="checkbox" name={operation.key} value={menu.id}
              aria-label={operation.label + ' ' + menu.name + ' (' + menu.code + ')'}
              checked={selectedByOperation.get(operation.key).has(menu.id)}
              onChange={event => onToggle(operation.key, menu.id, event.target.checked)}/>
          </td>)}
        </tr>)}
        {!menus.length && <tr><td className="admin-empty" colSpan={operations.length + 2}>No menus configured.</td></tr>}
      </tbody>
    </table>
  </div>;
}

